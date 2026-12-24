use super::games::database_for_app;
use gcc_core::GameId;
use gcc_database::GameProfile;

#[tauri::command]
pub fn get_game_benchmarks(
    app: tauri::AppHandle,
    id: GameId,
) -> Result<Vec<serde_json::Value>, String> {
    database_for_app(&app)?
        .game_benchmark_history(Some(&id))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_game_profile(app: tauri::AppHandle, id: GameId) -> Result<GameProfile, String> {
    database_for_app(&app)?
        .get_game_profile(&id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_game_profile(
    app: tauri::AppHandle,
    id: GameId,
    profile: GameProfile,
) -> Result<(), String> {
    if profile.apply_power_on_launch {
        let preset = profile
            .power_preset_id
            .as_ref()
            .ok_or("Choose a power preset first.")?;
        super::presets::preview_game_mode_preset(preset.clone())?;
    }
    database_for_app(&app)?
        .save_game_profile(&id, &profile)
        .map_err(|e| e.to_string())
}
