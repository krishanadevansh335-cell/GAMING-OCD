use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct SystemSummary {
    pub os_name: String,
    pub hostname: String,
    pub arch: String,
    pub active_game_mode: bool,
    pub bazzite: bool,
    pub steam_gaming_mode: bool,
}

fn detected_hostname() -> String {
    #[cfg(target_os = "windows")]
    if let Ok(name) = std::env::var("COMPUTERNAME") {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            return trimmed.to_owned();
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(name) = std::fs::read_to_string("/etc/hostname") {
            let trimmed = name.trim();
            if !trimmed.is_empty() {
                return trimmed.to_owned();
            }
        }
        if let Ok(name) = std::env::var("HOSTNAME") {
            let trimmed = name.trim();
            if !trimmed.is_empty() {
                return trimmed.to_owned();
            }
        }
    }
    "Unknown-Host".to_owned()
}

#[tauri::command]
pub fn get_system_summary() -> SystemSummary {
    SystemSummary {
        os_name: std::env::consts::OS.to_string(),
        hostname: detected_hostname(),
        arch: std::env::consts::ARCH.to_string(),
        active_game_mode: gcc_game_mode::GameModeController::has_active_session().unwrap_or(false),
        bazzite: platform_linux::is_bazzite(),
        steam_gaming_mode: cfg!(target_os = "linux")
            && std::env::var("SteamGamepadUI").is_ok_and(|v| v == "1"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn system_summary_uses_non_empty_hostname() {
        let summary = get_system_summary();
        assert!(!summary.hostname.trim().is_empty());
        assert_ne!(summary.hostname, "Gaming-Rig");
    }
}
