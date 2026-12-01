use gcc_core::GameEntry;
use gcc_game_mode::GameModeConfig;
use gcc_launcher::LauncherService;
use gcc_library::{GameScanner, SteamScanner};
use serde::{Deserialize, Serialize};
use std::sync::Mutex;

static LAUNCHER: Mutex<Option<LauncherService>> = Mutex::new(None);
static SCANNED_GAMES: Mutex<Vec<GameEntry>> = Mutex::new(Vec::new());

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
    let games = scanner.scan().map_err(|e| e.to_string())?;
    if let Ok(mut cache) = SCANNED_GAMES.lock() {
        *cache = games.clone();
    }
    Ok(games)
}

#[tauri::command]
pub fn launch_game_by_id(id: String) -> Result<LaunchResult, String> {
    // Look up scanned GameEntry from cache, or rescan if cache is empty
    let game_entry = {
        let cached = SCANNED_GAMES
            .lock()
            .map_err(|e| e.to_string())?
            .iter()
            .find(|g| g.id == id)
            .cloned();

        if let Some(found) = cached {
            found
        } else {
            let fresh = SteamScanner.scan().map_err(|e| e.to_string())?;
            if let Ok(mut cache) = SCANNED_GAMES.lock() {
                *cache = fresh.clone();
            }
            fresh
                .into_iter()
                .find(|g| g.id == id)
                .ok_or_else(|| format!("Game with id '{}' not found in Steam library", id))?
        }
    };

    let mut launcher_guard = LAUNCHER.lock().map_err(|e| e.to_string())?;
    if launcher_guard.is_none() {
        *launcher_guard = Some(LauncherService::new());
    }
    let launcher = launcher_guard.as_mut().unwrap();

    let (pid, session_opt) = launcher.launch(&game_entry).map_err(|e| e.to_string())?;
    let suspended_count = session_opt
        .as_ref()
        .map(|s| s.session.suspended_pids.len())
        .unwrap_or(0);

    Ok(LaunchResult {
        pid,
        game_title: game_entry.title,
        suspended_count,
        status: "Active (Auto-resume watcher monitoring real game PID)".into(),
    })
}

#[tauri::command]
pub fn get_gamemode_config() -> Result<GameModeConfig, String> {
    let mut launcher_guard = LAUNCHER.lock().map_err(|e| e.to_string())?;
    if launcher_guard.is_none() {
        *launcher_guard = Some(LauncherService::new());
    }
    launcher_guard
        .as_ref()
        .unwrap()
        .game_mode
        .get_config()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn update_gamemode_config(config: GameModeConfig) -> Result<(), String> {
    let mut launcher_guard = LAUNCHER.lock().map_err(|e| e.to_string())?;
    if launcher_guard.is_none() {
        *launcher_guard = Some(LauncherService::new());
    }
    launcher_guard
        .as_ref()
        .unwrap()
        .game_mode
        .update_config(&config)
        .map_err(|e| e.to_string())
}
