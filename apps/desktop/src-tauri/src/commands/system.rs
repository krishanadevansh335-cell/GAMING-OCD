use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct SystemSummary {
    pub os_name: String,
    pub hostname: String,
    pub arch: String,
    pub active_game_mode: bool,
}

#[tauri::command]
pub fn get_system_summary() -> SystemSummary {
    let hostname = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "Unknown device".to_string());
    SystemSummary {
        os_name: std::env::consts::OS.to_string(),
        hostname,
        arch: std::env::consts::ARCH.to_string(),
        // Game Mode detection is not provided by the current platform layer.
        active_game_mode: false,
    }
}
