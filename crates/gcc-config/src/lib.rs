use gcc_core::{GccError, Result};
use platform_windows::{get_active_power_scheme, set_active_power_scheme};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TweakLifecycle {
    SystemConfiguration,
    PersistentOptimization,
    SessionOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RiskLevel {
    Low,
    Medium,
    High,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TweakPrerequisites {
    pub min_windows_build: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TypedOperation {
    RegistryValue {
        hive: String,
        path: String,
        name: String,
        value_type: String,
        data: String,
    },
    ServiceStartup {
        service_name: String,
        startup_type: String,
    },
    PowerPlan {
        action: String,
        scheme_guid: String,
    },
    WingetPackage {
        package_id: String,
        action: String,
    },
    ScheduledTask {
        task_path: String,
        enabled: bool,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum VerifySpec {
    PowerPlanActive {
        expected_guid: String,
    },
    RegistryEquals {
        hive: String,
        path: String,
        name: String,
    },
    ServiceStartupEquals {
        service_name: String,
        expected: String,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TweakDefinition {
    pub id: String,
    pub name: String,
    pub category: String,
    pub lifecycle: TweakLifecycle,
    pub risk_level: RiskLevel,
    pub requires_admin: bool,
    pub requires_reboot: bool,
    pub reversible: bool,
    pub prerequisites: Option<TweakPrerequisites>,
    pub operations: Vec<TypedOperation>,
    pub verify: Option<VerifySpec>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DryRunPreviewItem {
    pub tweak_id: String,
    pub allowed: bool,
    pub reason: String,
    pub current_state: Option<String>,
    pub target_state: String,
}

const FORBIDDEN_SERVICE_PREFIXES: &[&str] = &[
    "windefend",
    "msmpeng",
    "securityhealth",
    "wscsvc",
    "wuauserv",
    "bits",
    "usosvc",
    "easyanticheat",
    "battleye",
    "vgc",
    "vgk",
    "eaanticheat",
    "audiosrv",
    "audioendpointbuilder",
    "dhcp",
    "dnscache",
    "nsi",
    "rpcss",
    "nvdisplay",
];

const FORBIDDEN_REGISTRY_SUBSTRINGS: &[&str] = &[
    "windows defender",
    "windowsupdate",
    "security center",
    "smartscreen",
];

pub struct WindowsConfigEngine {
    catalog: Vec<TweakDefinition>,
}

impl WindowsConfigEngine {
    pub fn from_catalog(catalog: Vec<TweakDefinition>) -> Self {
        Self { catalog }
    }

    pub fn load_from_file(path: &Path) -> Result<Self> {
        let raw = fs::read_to_string(path)?;
        let catalog: Vec<TweakDefinition> = serde_json::from_str(&raw)?;
        Ok(Self { catalog })
    }

    pub fn catalog(&self) -> &[TweakDefinition] {
        &self.catalog
    }

    /// Hard safety guardrail check per `WINDOWS_CONFIGURATION_SAFETY_MODEL.md`.
    pub fn validate_safety(tweak: &TweakDefinition) -> Result<()> {
        for op in &tweak.operations {
            match op {
                TypedOperation::ServiceStartup { service_name, .. } => {
                    let lower = service_name.to_lowercase();
                    if FORBIDDEN_SERVICE_PREFIXES
                        .iter()
                        .any(|p| lower.starts_with(p))
                    {
                        return Err(GccError::Platform(format!(
                            "Blocked by safety model: cannot modify protected service '{}'",
                            service_name
                        )));
                    }
                }
                TypedOperation::RegistryValue { path, .. } => {
                    let lower = path.to_lowercase();
                    if FORBIDDEN_REGISTRY_SUBSTRINGS
                        .iter()
                        .any(|s| lower.contains(s))
                    {
                        return Err(GccError::Platform(format!(
                            "Blocked by safety model: cannot modify protected registry path '{}'",
                            path
                        )));
                    }
                }
                _ => {}
            }
        }
        Ok(())
    }

    /// Non-mutating dry-run diff preview.
    pub fn dry_run(&self, tweak_ids: &[String]) -> Vec<DryRunPreviewItem> {
        let mut previews = Vec::new();
        for id in tweak_ids {
            let Some(tweak) = self.catalog.iter().find(|t| &t.id == id) else {
                previews.push(DryRunPreviewItem {
                    tweak_id: id.clone(),
                    allowed: false,
                    reason: "Tweak ID not found in catalog".into(),
                    current_state: None,
                    target_state: "unknown".into(),
                });
                continue;
            };

            if let Err(e) = Self::validate_safety(tweak) {
                previews.push(DryRunPreviewItem {
                    tweak_id: id.clone(),
                    allowed: false,
                    reason: e.to_string(),
                    current_state: None,
                    target_state: "blocked".into(),
                });
                continue;
            }

            let current_state = get_active_power_scheme().ok();
            let target_state = format!("{} ({} operation(s))", tweak.name, tweak.operations.len());
            previews.push(DryRunPreviewItem {
                tweak_id: id.clone(),
                allowed: true,
                reason: "Safety checks passed".into(),
                current_state,
                target_state,
            });
        }
        previews
    }

    /// Applies a single validated `power_plan` tweak with dynamic pre-change snapshot
    /// and post-apply verification.
    pub fn apply_power_tweak(&self, tweak_id: &str) -> Result<Option<String>> {
        let tweak = self
            .catalog
            .iter()
            .find(|t| t.id == tweak_id)
            .ok_or_else(|| GccError::Platform(format!("Unknown tweak '{}'", tweak_id)))?;
        Self::validate_safety(tweak)?;

        let prior = get_active_power_scheme().ok();
        for op in &tweak.operations {
            if let TypedOperation::PowerPlan {
                action,
                scheme_guid,
            } = op
            {
                if action == "set_active" {
                    set_active_power_scheme(scheme_guid)?;
                    let verified = get_active_power_scheme()?;
                    if !verified.eq_ignore_ascii_case(scheme_guid) {
                        return Err(GccError::Platform(format!(
                            "Post-apply verification failed: expected {}, got {}",
                            scheme_guid, verified
                        )));
                    }
                }
            }
        }
        Ok(prior)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn safety_model_blocks_defender_and_windows_update() {
        let defender_tweak = TweakDefinition {
            id: "bad.defender".into(),
            name: "Disable Defender".into(),
            category: "security".into(),
            lifecycle: TweakLifecycle::SystemConfiguration,
            risk_level: RiskLevel::High,
            requires_admin: true,
            requires_reboot: false,
            reversible: false,
            prerequisites: None,
            operations: vec![TypedOperation::ServiceStartup {
                service_name: "WinDefend".into(),
                startup_type: "Disabled".into(),
            }],
            verify: None,
        };
        assert!(WindowsConfigEngine::validate_safety(&defender_tweak).is_err());

        let update_tweak = TweakDefinition {
            id: "bad.wu".into(),
            name: "Disable Update".into(),
            category: "system".into(),
            lifecycle: TweakLifecycle::SystemConfiguration,
            risk_level: RiskLevel::High,
            requires_admin: true,
            requires_reboot: false,
            reversible: false,
            prerequisites: None,
            operations: vec![TypedOperation::ServiceStartup {
                service_name: "wuauserv".into(),
                startup_type: "Disabled".into(),
            }],
            verify: None,
        };
        assert!(WindowsConfigEngine::validate_safety(&update_tweak).is_err());
    }

    #[test]
    fn catalog_json_parses_cleanly() {
        let raw = include_str!("../../../data/windows_tweaks.json");
        let parsed: Vec<TweakDefinition> = serde_json::from_str(raw).unwrap();
        assert!(!parsed.is_empty());
        for tweak in &parsed {
            assert!(WindowsConfigEngine::validate_safety(tweak).is_ok());
        }
    }
}
