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

#[tauri::command]
pub fn get_system_summary() -> SystemSummary {
    SystemSummary {
        os_name: std::env::consts::OS.to_string(),
        hostname: "Gaming-Rig".to_string(),
        arch: std::env::consts::ARCH.to_string(),
        active_game_mode: gcc_game_mode::GameModeController::has_active_session().unwrap_or(false),
        bazzite: platform_linux::is_bazzite(),
        steam_gaming_mode: cfg!(target_os = "linux")
            && std::env::var("SteamGamepadUI").is_ok_and(|v| v == "1"),
    }
}
