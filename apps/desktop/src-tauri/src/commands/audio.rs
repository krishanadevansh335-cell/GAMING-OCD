use platform_windows::{
    detect_mumble, launch_mumble as win_launch_mumble, list_windows_audio_devices, AudioDeviceInfo,
    MumbleStatus,
};

#[tauri::command]
pub fn get_mumble_status() -> MumbleStatus {
    detect_mumble()
}

#[tauri::command]
pub fn launch_mumble() -> Result<u32, String> {
    win_launch_mumble().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_audio_devices() -> Vec<AudioDeviceInfo> {
    list_windows_audio_devices()
}
