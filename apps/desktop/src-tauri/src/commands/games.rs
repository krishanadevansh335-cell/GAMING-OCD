use gcc_core::{ExecutionTarget, GameEntry, PlatformId};
use gcc_launcher::LauncherService;
use gcc_library::{GameScanner, SteamScanner};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;

static LAUNCHER: Mutex<Option<LauncherService>> = Mutex::new(None);

#[derive(Debug, Serialize, Deserialize)]
pub struct LaunchResult {
    pub pid: u32,
    pub game_title: String,
    pub suspended_count: usize,
    pub status: String,
}

#[tauri::command]
pub fn list_games() -> Result<Vec<GameEntry>, String> {
    let scanner = SteamScanner;
    scanner.scan().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn launch_game_by_id(id: String) -> Result<LaunchResult, String> {
    let mut launcher_guard = LAUNCHER.lock().map_err(|e| e.to_string())?;
    if launcher_guard.is_none() {
        *launcher_guard = Some(LauncherService::new());
    }
    let launcher = launcher_guard.as_mut().unwrap();

    // Look up or construct game entry
    let game = GameEntry {
        id: id.clone(),
        title: if id == "steam_cyberpunk" {
            "Cyberpunk 2077".into()
        } else if id == "steam_elden_ring" {
            "Elden Ring".into()
        } else {
            "Target Game".into()
        },
        platform: PlatformId::Steam,
        executable_path: Some("cmd.exe".into()), // Test fallback or real game binary
        install_directory: None,
        launch_arguments: vec!["/c".into(), "timeout /t 5".into()],
        target: ExecutionTarget::NativeWindows,
        is_favorite: true,
        banner_image: None,
    };

    let (pid, session_opt) = launcher.launch(&game).map_err(|e| e.to_string())?;
    let suspended_count = session_opt
        .as_ref()
        .map(|s| s.session.suspended_pids.len())
        .unwrap_or(0);

    Ok(LaunchResult {
        pid,
        game_title: game.title,
        suspended_count,
        status: "Active (Auto-resume watcher monitoring PID)".into(),
    })
}
