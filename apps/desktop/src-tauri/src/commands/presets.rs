use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex, OnceLock,
};
use std::time::{SystemTime, UNIX_EPOCH};

static PRESET_OPERATION: Mutex<()> = Mutex::new(());
static PRESET_OWNED: AtomicBool = AtomicBool::new(false);
static PRESET_OWNER_TOKEN: OnceLock<String> = OnceLock::new();
fn owner_token() -> &'static str {
    PRESET_OWNER_TOKEN.get_or_init(|| uuid::Uuid::new_v4().to_string())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PowerPlanOption {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameModePreset {
    pub id: String,
    pub name: String,
    pub built_in: bool,
    pub description: String,
    /// Target OS power plan ID, or `None` to leave power plan unchanged.
    pub target_power_plan_id: Option<String>,
    /// Automatic background-process suspension is intentionally kept disabled.
    pub process_suspension: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetChangePreview {
    pub setting: String,
    pub current_value: Option<String>,
    pub proposed_value: Option<String>,
    pub supported: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PresetJournal {
    pub preset_id: String,
    pub preset_name: String,
    pub prior_power_plan_id: Option<String>,
    pub applied_power_plan_id: Option<String>,
    pub applied_at_epoch_secs: u64,
    #[serde(default)]
    pub owner_token: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct GameModePresetsState {
    pub platform: String,
    pub active_power_plan: Option<PowerPlanOption>,
    pub available_power_plans: Vec<PowerPlanOption>,
    pub presets: Vec<GameModePreset>,
    pub active_preset_id: Option<String>,
    pub pending_recovery: Option<PresetJournal>,
    pub process_suspension_enabled: bool,
    pub power_notes: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct PresetActionResult {
    pub applied: bool,
    pub restored: bool,
    pub message: String,
    pub warnings: Vec<String>,
    pub state: GameModePresetsState,
}

fn config_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Some(base) = std::env::var_os("LOCALAPPDATA") {
            return PathBuf::from(base).join("gaming-ocd");
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Some(base) = std::env::var_os("XDG_CONFIG_HOME") {
            return PathBuf::from(base).join("gaming-ocd");
        }
        if let Some(home) = std::env::var_os("HOME") {
            return PathBuf::from(home).join(".config").join("gaming-ocd");
        }
    }
    std::env::temp_dir().join("gaming-ocd")
}

fn custom_presets_path() -> PathBuf {
    config_dir().join("game_mode_presets.json")
}

fn journal_path() -> PathBuf {
    config_dir().join("game_mode_preset_journal.json")
}

fn atomic_write_json<T: Serialize>(path: &PathBuf, value: &T) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Could not create config directory: {e}"))?;
    }
    let tmp = path.with_extension(format!("{}.tmp", uuid::Uuid::new_v4()));
    let data = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
    let mut file = File::create(&tmp)
        .map_err(|e| format!("Could not create temp file {}: {e}", tmp.display()))?;
    file.write_all(&data)
        .map_err(|e| format!("Could not write temp file: {e}"))?;
    file.sync_all()
        .map_err(|e| format!("Could not sync temp file: {e}"))?;
    drop(file);
    fs::rename(&tmp, path).map_err(|e| format!("Could not finalize {}: {e}", path.display()))
}

fn create_recovery_journal(journal: &PresetJournal) -> Result<(), String> {
    create_recovery_journal_at(&journal_path(), journal)
}

fn create_recovery_journal_at(
    path: &std::path::Path,
    journal: &PresetJournal,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec_pretty(journal).map_err(|e| e.to_string())?;
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .map_err(|e| format!("Could not exclusively create preset recovery journal: {e}"))?;
    file.write_all(&bytes)
        .and_then(|_| file.sync_all())
        .map_err(|e| format!("Could not persist preset recovery journal: {e}"))
}

fn read_journal() -> Result<Option<PresetJournal>, String> {
    let raw = match fs::read_to_string(journal_path()) {
        Ok(raw) => raw,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(format!("Could not read preset recovery journal: {error}")),
    };
    serde_json::from_str(&raw)
        .map(Some)
        .map_err(|error| format!("Invalid preset recovery journal: {error}"))
}

fn read_custom_presets() -> Vec<GameModePreset> {
    let Ok(raw) = fs::read_to_string(custom_presets_path()) else {
        return Vec::new();
    };
    serde_json::from_str::<Vec<GameModePreset>>(&raw)
        .unwrap_or_default()
        .into_iter()
        .filter(|p| !p.built_in && !p.id.is_empty() && !p.name.trim().is_empty())
        .map(|mut p| {
            // Safety guardrail: automatic process suspension remains disabled.
            p.process_suspension = false;
            p
        })
        .collect()
}

fn now_epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(target_os = "windows")]
fn parse_windows_power_plans(output: &str) -> Vec<PowerPlanOption> {
    let mut plans = Vec::new();
    for line in output.lines() {
        let Some(id) = line.split_whitespace().find(|part| {
            part.len() == 36
                && part.bytes().enumerate().all(|(i, b)| {
                    if [8, 13, 18, 23].contains(&i) {
                        b == b'-'
                    } else {
                        b.is_ascii_hexdigit()
                    }
                })
        }) else {
            continue;
        };
        let name = line
            .split_once('(')
            .and_then(|(_, rest)| rest.rsplit_once(')'))
            .map(|(n, _)| n.trim().to_owned())
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| id.to_owned());
        plans.push(PowerPlanOption {
            id: id.to_owned(),
            name,
        });
    }
    plans
}

#[cfg(target_os = "windows")]
fn os_power_plans() -> (Vec<PowerPlanOption>, Option<String>, Vec<String>) {
    let mut notes = Vec::new();
    let output = match std::process::Command::new("powercfg").arg("/list").output() {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).into_owned(),
        Ok(o) => {
            notes.push(format!(
                "powercfg /list failed: {}",
                String::from_utf8_lossy(&o.stderr).trim()
            ));
            return (Vec::new(), None, notes);
        }
        Err(e) => {
            notes.push(format!("Could not query Windows power plans: {e}"));
            return (Vec::new(), None, notes);
        }
    };
    let plans = parse_windows_power_plans(&output);
    let active = platform_windows::get_active_power_scheme()
        .ok()
        .or_else(|| {
            output.lines().find(|l| l.contains('*')).and_then(|l| {
                parse_windows_power_plans(l)
                    .into_iter()
                    .next()
                    .map(|p| p.id)
            })
        });
    if plans.is_empty() {
        notes.push("No Windows power plans were reported by powercfg.".into());
    }
    (plans, active, notes)
}

#[cfg(target_os = "linux")]
fn os_power_plans() -> (Vec<PowerPlanOption>, Option<String>, Vec<String>) {
    let mut notes = vec![
        "Linux power profiles use powerprofilesctl when installed. Bazzite runtime support has not been live-tested.".into(),
    ];
    let list = match std::process::Command::new("powerprofilesctl")
        .arg("list")
        .output()
    {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).into_owned(),
        Ok(o) => {
            notes.push(format!(
                "powerprofilesctl list failed: {}",
                String::from_utf8_lossy(&o.stderr).trim()
            ));
            return (Vec::new(), None, notes);
        }
        Err(e) => {
            notes.push(format!(
                "powerprofilesctl is unavailable on this system: {e}"
            ));
            return (Vec::new(), None, notes);
        }
    };
    let active = std::process::Command::new("powerprofilesctl")
        .arg("get")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
        .filter(|s| !s.is_empty());
    let plans = list
        .lines()
        .filter_map(|line| {
            let id = line
                .trim()
                .trim_start_matches('*')
                .trim()
                .strip_suffix(':')?;
            ["power-saver", "balanced", "performance"]
                .contains(&id)
                .then(|| PowerPlanOption {
                    id: id.to_owned(),
                    name: id.to_owned(),
                })
        })
        .collect();
    (plans, active, notes)
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn os_power_plans() -> (Vec<PowerPlanOption>, Option<String>, Vec<String>) {
    (
        Vec::new(),
        None,
        vec!["Power plan switching is unsupported on this OS.".into()],
    )
}

#[cfg(target_os = "windows")]
fn apply_os_power_plan(id: &str) -> Result<(), String> {
    platform_windows::set_active_power_scheme(id)
        .map_err(|e| format!("Failed to set Windows power plan: {e}"))
}

#[cfg(target_os = "linux")]
fn apply_os_power_plan(id: &str) -> Result<(), String> {
    let output = std::process::Command::new("powerprofilesctl")
        .args(["set", id])
        .output()
        .map_err(|e| format!("Could not run powerprofilesctl: {e}"))?;
    if !output.status.success() {
        return Err(format!(
            "powerprofilesctl set failed: {}",
            String::from_utf8_lossy(&output.stderr).trim()
        ));
    }
    Ok(())
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn apply_os_power_plan(_id: &str) -> Result<(), String> {
    Err("Power plan switching is unsupported on this OS.".into())
}

fn find_balanced_plan(plans: &[PowerPlanOption]) -> Option<String> {
    plans
        .iter()
        .find(|p| {
            p.id.eq_ignore_ascii_case("381b4222-f694-41f0-9685-ff5bb260df2e")
                || p.id.eq_ignore_ascii_case("balanced")
                || p.name.to_ascii_lowercase().contains("balanced")
        })
        .map(|p| p.id.clone())
}

fn find_gaming_plan(plans: &[PowerPlanOption]) -> Option<String> {
    plans
        .iter()
        .find(|p| {
            p.id.eq_ignore_ascii_case("e9a42b02-d5df-448d-aa00-03f14749eb61")
                || p.id
                    .eq_ignore_ascii_case("8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c")
                || p.id.eq_ignore_ascii_case("performance")
                || p.name.to_ascii_lowercase().contains("ultimate")
                || p.name.to_ascii_lowercase().contains("high performance")
                || p.name.to_ascii_lowercase().contains("performance")
        })
        .map(|p| p.id.clone())
}

fn built_in_presets(plans: &[PowerPlanOption]) -> Vec<GameModePreset> {
    vec![
        GameModePreset {
            id: "balanced".into(),
            name: "Balanced".into(),
            built_in: true,
            description: "Selects the OS Balanced power plan when available. Keeps automatic process suspension disabled.".into(),
            target_power_plan_id: find_balanced_plan(plans),
            process_suspension: false,
        },
        GameModePreset {
            id: "gaming".into(),
            name: "Gaming".into(),
            built_in: true,
            description: "Selects High/Ultimate Performance (or Linux performance) when available. Keeps automatic process suspension disabled.".into(),
            target_power_plan_id: find_gaming_plan(plans),
            process_suspension: false,
        },
    ]
}

fn build_state() -> GameModePresetsState {
    let (plans, active_id, mut notes) = os_power_plans();
    let active_power_plan = active_id.as_ref().map(|id| {
        plans
            .iter()
            .find(|p| p.id.eq_ignore_ascii_case(id))
            .cloned()
            .unwrap_or_else(|| PowerPlanOption {
                id: id.clone(),
                name: id.clone(),
            })
    });
    let mut presets = built_in_presets(&plans);
    presets.extend(read_custom_presets());
    let journal = match read_journal() {
        Ok(journal) => journal,
        Err(error) => {
            notes.push(error);
            None
        }
    };
    let active_preset_id = journal.as_ref().map(|j| j.preset_id.clone());

    GameModePresetsState {
        platform: std::env::consts::OS.into(),
        active_power_plan,
        available_power_plans: plans,
        presets,
        active_preset_id,
        pending_recovery: journal,
        process_suspension_enabled: false,
        power_notes: notes,
    }
}

fn preview_for(preset: &GameModePreset, state: &GameModePresetsState) -> Vec<PresetChangePreview> {
    let current_name = state
        .active_power_plan
        .as_ref()
        .map(|p| format!("{} ({})", p.name, p.id));

    let power_change = match &preset.target_power_plan_id {
        Some(target_id) => {
            if let Some(plan) = state
                .available_power_plans
                .iter()
                .find(|p| p.id.eq_ignore_ascii_case(target_id))
            {
                PresetChangePreview {
                    setting: "OS power plan".into(),
                    current_value: current_name,
                    proposed_value: Some(format!("{} ({})", plan.name, plan.id)),
                    supported: true,
                    reason: None,
                }
            } else {
                PresetChangePreview {
                    setting: "OS power plan".into(),
                    current_value: current_name,
                    proposed_value: Some(target_id.clone()),
                    supported: false,
                    reason: Some("The target power plan is not installed on this system.".into()),
                }
            }
        }
        None => PresetChangePreview {
            setting: "OS power plan".into(),
            current_value: current_name,
            proposed_value: None,
            supported: false,
            reason: Some(
                "No matching High/Ultimate Performance or Balanced power plan is exposed by this OS."
                    .into(),
            ),
        },
    };

    vec![
        power_change,
        PresetChangePreview {
            setting: "Automatic process suspension".into(),
            current_value: Some("Disabled".into()),
            proposed_value: Some("Disabled".into()),
            supported: false,
            reason: Some("Intentionally kept disabled for OS and anti-cheat safety.".into()),
        },
    ]
}

#[tauri::command]
pub fn get_game_mode_presets_state() -> GameModePresetsState {
    build_state()
}

#[tauri::command]
pub fn preview_game_mode_preset(preset_id: String) -> Result<Vec<PresetChangePreview>, String> {
    let state = build_state();
    let preset = state
        .presets
        .iter()
        .find(|p| p.id == preset_id)
        .ok_or_else(|| format!("Unknown preset '{preset_id}'."))?;
    Ok(preview_for(preset, &state))
}

#[tauri::command]
pub fn apply_game_mode_preset(preset_id: String) -> Result<PresetActionResult, String> {
    let _operation = PRESET_OPERATION.lock().map_err(|e| e.to_string())?;
    // A corrupt journal must never be overwritten by a new change.
    let existing_journal = read_journal()?;
    if existing_journal
        .as_ref()
        .is_some_and(|journal| journal.owner_token.as_deref() != Some(owner_token()))
    {
        return Err("A previous or another GCC instance's preset is pending. Review and restore it before applying another.".into());
    }
    let state = build_state();
    if let Some(journal) = &state.pending_recovery {
        let current = state
            .active_power_plan
            .as_ref()
            .map(|plan| plan.id.as_str());
        if !current
            .zip(journal.applied_power_plan_id.as_deref())
            .is_some_and(|(a, b)| a.eq_ignore_ascii_case(b))
        {
            return Err("The power plan changed independently. Clear the pending preset with Restore before applying another.".into());
        }
    }
    let preset = state
        .presets
        .iter()
        .find(|p| p.id == preset_id)
        .cloned()
        .ok_or_else(|| format!("Unknown preset '{preset_id}'."))?;

    let prior_plan_id = state
        .pending_recovery
        .as_ref()
        .and_then(|j| j.prior_power_plan_id.clone())
        .or_else(|| state.active_power_plan.as_ref().map(|p| p.id.clone()));

    let mut warnings = Vec::new();
    let applied_plan_id = match &preset.target_power_plan_id {
        Some(target_id)
            if state
                .available_power_plans
                .iter()
                .any(|p| p.id.eq_ignore_ascii_case(target_id)) =>
        {
            if prior_plan_id.is_none() {
                return Err(
                    "The current power plan could not be verified. No settings were changed."
                        .into(),
                );
            }
            // Persist recovery journal BEFORE changing OS settings.
            let journal = PresetJournal {
                preset_id: preset.id.clone(),
                preset_name: preset.name.clone(),
                prior_power_plan_id: prior_plan_id.clone(),
                applied_power_plan_id: Some(target_id.clone()),
                applied_at_epoch_secs: now_epoch_secs(),
                owner_token: Some(owner_token().to_owned()),
            };
            if existing_journal.is_some() {
                atomic_write_json(&journal_path(), &journal)?;
            } else {
                create_recovery_journal(&journal)?;
            }
            if let Err(err) = apply_os_power_plan(target_id) {
                let _ = fs::remove_file(journal_path());
                return Err(err);
            }
            PRESET_OWNED.store(true, Ordering::SeqCst);
            Some(target_id.clone())
        }
        Some(_) => {
            warnings.push(
                "Target power plan is not installed on this system; no OS settings were changed."
                    .into(),
            );
            None
        }
        None => {
            warnings.push(
                "No supported OS power plan matches this preset on this system; no OS settings were changed."
                    .into(),
            );
            None
        }
    };

    let updated = build_state();
    let applied = applied_plan_id.is_some();
    let message = if applied {
        format!(
            "Applied '{}' preset (previous power plan saved for restore). Automatic process suspension remains disabled.",
            preset.name
        )
    } else {
        format!(
            "Preset '{}' is not supported by this OS's available power plans. Nothing was changed.",
            preset.name
        )
    };

    Ok(PresetActionResult {
        applied,
        restored: false,
        message,
        warnings,
        state: updated,
    })
}

/// Restores the saved previous power plan if a preset journal exists.
/// Safe to call on app exit, cancellation, or crash recovery.
pub fn restore_active_preset_if_any() -> Result<Option<String>, String> {
    restore_preset(false)
}

fn restore_preset(require_owner: bool) -> Result<Option<String>, String> {
    let _operation = PRESET_OPERATION.lock().map_err(|e| e.to_string())?;
    let Some(journal) = read_journal()? else {
        PRESET_OWNED.store(false, Ordering::SeqCst);
        return Ok(None);
    };
    if require_owner && journal.owner_token.as_deref() != Some(owner_token()) {
        PRESET_OWNED.store(false, Ordering::SeqCst);
        return Ok(None);
    }
    let Some(prior_id) = journal.prior_power_plan_id.as_deref() else {
        return Err("No prior power plan was recorded. Recovery journal retained.".into());
    };

    let (_, current, _) = os_power_plans();
    let current =
        current.ok_or("Could not verify the current power plan; recovery journal retained.")?;
    if !journal
        .applied_power_plan_id
        .as_deref()
        .is_some_and(|id| id.eq_ignore_ascii_case(&current))
    {
        fs::remove_file(journal_path())
            .map_err(|e| format!("Could not clear preset journal: {e}"))?;
        PRESET_OWNED.store(false, Ordering::SeqCst);
        return Ok(Some(
            "Power plan changed independently. Left the current plan unchanged.".into(),
        ));
    }
    apply_os_power_plan(prior_id)?;
    fs::remove_file(journal_path())
        .map_err(|e| format!("Restored power plan but could not clear recovery journal: {e}"))?;
    PRESET_OWNED.store(false, Ordering::SeqCst);
    Ok(Some(format!(
        "Restored previous OS power plan ({prior_id}) after '{}'.",
        journal.preset_name
    )))
}

/// Closing a second GCC instance must not undo the first instance's preset.
pub fn restore_owned_preset_on_exit() -> Result<Option<String>, String> {
    if PRESET_OWNED.load(Ordering::SeqCst) {
        restore_preset(true)
    } else {
        Ok(None)
    }
}

#[tauri::command]
pub fn restore_game_mode_preset() -> Result<PresetActionResult, String> {
    let outcome = restore_active_preset_if_any()?;
    let restored = outcome
        .as_ref()
        .is_some_and(|message| message.starts_with("Restored previous"));
    let message = outcome.unwrap_or_else(|| "No active Game Mode preset change to restore.".into());
    Ok(PresetActionResult {
        applied: false,
        restored,
        message,
        warnings: Vec::new(),
        state: build_state(),
    })
}

#[tauri::command]
pub fn save_custom_game_mode_preset(
    name: String,
    power_plan_id: Option<String>,
) -> Result<GameModePresetsState, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.len() > 64 {
        return Err("Preset name must be between 1 and 64 characters.".into());
    }
    let state = build_state();
    if let Some(ref pid) = power_plan_id {
        if !state
            .available_power_plans
            .iter()
            .any(|p| p.id.eq_ignore_ascii_case(pid))
        {
            return Err("Selected power plan is not available on this system.".into());
        }
    }
    let mut custom = read_custom_presets();
    let slug = trimmed
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>();
    let id = format!(
        "custom-{}-{}",
        slug.trim_matches('-'),
        &uuid::Uuid::new_v4().simple().to_string()[..6]
    );
    custom.push(GameModePreset {
        id,
        name: trimmed.to_owned(),
        built_in: false,
        description: "Custom user preset. Automatic process suspension remains disabled.".into(),
        target_power_plan_id: power_plan_id,
        process_suspension: false,
    });
    atomic_write_json(&custom_presets_path(), &custom)?;
    Ok(build_state())
}

#[tauri::command]
pub fn reset_game_mode_presets() -> Result<GameModePresetsState, String> {
    let path = custom_presets_path();
    if path.exists() {
        fs::remove_file(&path).map_err(|e| format!("Could not remove custom presets: {e}"))?;
    }
    Ok(build_state())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn built_in_presets_keep_process_suspension_disabled() {
        let plans = vec![
            PowerPlanOption {
                id: "381b4222-f694-41f0-9685-ff5bb260df2e".into(),
                name: "Balanced".into(),
            },
            PowerPlanOption {
                id: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c".into(),
                name: "High performance".into(),
            },
        ];
        let presets = built_in_presets(&plans);
        assert_eq!(presets.len(), 2);
        assert!(presets.iter().all(|p| !p.process_suspension));
        assert_eq!(
            presets[0].target_power_plan_id.as_deref(),
            Some("381b4222-f694-41f0-9685-ff5bb260df2e")
        );
        assert_eq!(
            presets[1].target_power_plan_id.as_deref(),
            Some("8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c")
        );
    }

    #[test]
    fn gaming_preset_reports_unsupported_when_no_performance_plan_exists() {
        let plans = vec![PowerPlanOption {
            id: "381b4222-f694-41f0-9685-ff5bb260df2e".into(),
            name: "Balanced".into(),
        }];
        let gaming = built_in_presets(&plans)
            .into_iter()
            .find(|p| p.id == "gaming")
            .unwrap();
        assert!(gaming.target_power_plan_id.is_none());
        let state = GameModePresetsState {
            platform: "windows".into(),
            active_power_plan: Some(plans[0].clone()),
            available_power_plans: plans,
            presets: vec![gaming.clone()],
            active_preset_id: None,
            pending_recovery: None,
            process_suspension_enabled: false,
            power_notes: Vec::new(),
        };
        let preview = preview_for(&gaming, &state);
        assert!(!preview[0].supported);
        assert!(!preview[1].supported);
    }

    #[test]
    fn atomic_journal_round_trip() {
        let path = std::env::temp_dir().join(format!(
            "gcc-preset-journal-test-{}.json",
            uuid::Uuid::new_v4()
        ));
        let j = PresetJournal {
            preset_id: "gaming".into(),
            preset_name: "Gaming".into(),
            prior_power_plan_id: Some("381b4222-f694-41f0-9685-ff5bb260df2e".into()),
            applied_power_plan_id: Some("8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c".into()),
            applied_at_epoch_secs: 1700000000,
            owner_token: None,
        };
        atomic_write_json(&path, &j).unwrap();
        let loaded: PresetJournal =
            serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(loaded.preset_id, "gaming");
        assert_eq!(
            loaded.prior_power_plan_id.as_deref(),
            Some("381b4222-f694-41f0-9685-ff5bb260df2e")
        );
        let _ = fs::remove_file(path);
    }

    #[test]
    fn recovery_journal_cannot_be_claimed_twice() {
        let path = std::env::temp_dir().join(format!(
            "gcc-exclusive-journal-{}.json",
            uuid::Uuid::new_v4()
        ));
        let journal = PresetJournal {
            preset_id: "gaming".into(),
            preset_name: "Gaming".into(),
            prior_power_plan_id: Some("prior".into()),
            applied_power_plan_id: Some("next".into()),
            applied_at_epoch_secs: 1,
            owner_token: None,
        };
        create_recovery_journal_at(&path, &journal).unwrap();
        let original = fs::read(&path).unwrap();
        assert!(create_recovery_journal_at(&path, &journal).is_err());
        assert_eq!(fs::read(&path).unwrap(), original);
        let _ = fs::remove_file(path);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn parses_windows_powercfg_list_output() {
        let sample = "Existing Power Schemes (* Active)\nPower Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced) *";
        let plans = parse_windows_power_plans(sample);
        assert_eq!(plans.len(), 1);
        assert_eq!(plans[0].name, "Balanced");
        assert_eq!(plans[0].id, "381b4222-f694-41f0-9685-ff5bb260df2e");
    }
}
