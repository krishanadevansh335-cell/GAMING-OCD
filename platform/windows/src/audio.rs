use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioDeviceInfo {
    pub id: String,
    pub name: String,
    pub flow: String,
    pub status: String,
}

/// Enumerates active Windows AudioEndpoint devices (render & capture) under
/// standard user permissions without modifying system audio configuration.
pub fn list_windows_audio_devices() -> Vec<AudioDeviceInfo> {
    #[cfg(target_os = "windows")]
    {
        let script = r#"Get-PnpDevice -Class AudioEndpoint -Status OK | Select-Object InstanceId, FriendlyName, Status | ConvertTo-Json -Compress"#;
        if let Ok(output) = std::process::Command::new("powershell")
            .args(["-NoProfile", "-Command", script])
            .output()
        {
            if output.status.success() {
                let raw = String::from_utf8_lossy(&output.stdout);
                let trimmed = raw.trim();
                if !trimmed.is_empty() {
                    if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
                        let items = match val {
                            serde_json::Value::Array(arr) => arr,
                            obj @ serde_json::Value::Object(_) => vec![obj],
                            _ => vec![],
                        };
                        return items
                            .into_iter()
                            .filter_map(|item| {
                                let name = item.get("FriendlyName")?.as_str()?.to_string();
                                let id = item
                                    .get("InstanceId")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("")
                                    .to_string();
                                let status = item
                                    .get("Status")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("OK")
                                    .to_string();
                                let lower = name.to_lowercase();
                                let flow = if lower.contains("mic")
                                    || lower.contains("input")
                                    || lower.contains("line in")
                                {
                                    "Capture"
                                } else {
                                    "Render"
                                }
                                .to_string();
                                Some(AudioDeviceInfo {
                                    id,
                                    name,
                                    flow,
                                    status,
                                })
                            })
                            .collect();
                    }
                }
            }
        }
    }

    vec![]
}
