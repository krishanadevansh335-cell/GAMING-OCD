pub mod audio;
#[cfg(windows)]
pub fn key_is_down(key: i32) -> bool {
    unsafe { windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(key) < 0 }
}
#[cfg(windows)]
pub mod screen_capture;
// The COM implementation macro resolves these bindings from the crate root.
#[cfg(windows)]
extern crate self as windows_core;
#[cfg(windows)]
#[doc(hidden)]
pub use windows::core::*;
#[cfg(windows)]
pub mod loopback_poc;
#[cfg(windows)]
pub mod audio_mixer;
pub mod config;
pub mod execution_context;
pub mod mumble;
pub mod nvapi;
pub mod power;
pub mod process_freezer;
pub mod registry;
pub mod whitelist;

pub use audio::{list_windows_audio_devices, AudioDeviceInfo};
pub use config::GameModeConfig;
pub use execution_context::{current_process_integrity_rid, MEDIUM_INTEGRITY_RID};
pub use mumble::{detect_mumble, launch_mumble, MumbleStatus};
pub use nvapi::{check_drs_session, probe_nvapi, DrsProfileSnapshot, NvapiCapability};
pub use power::{
    detect_power_source, get_active_power_scheme, get_process_creation_time, guid_to_string,
    restore_process_priority, set_active_power_scheme, set_process_priority, PowerSource,
    ProcessPriorityLevel, GUID_HIGH_PERFORMANCE, GUID_ULTIMATE_PERFORMANCE,
};
pub use process_freezer::{ProcessFreezer, SuspendedSession};
pub use registry::{read_dword, write_dword, RegistryHive};
pub use whitelist::ProcessWhitelist;

pub fn is_windows_gaming_environment() -> bool {
    cfg!(target_os = "windows")
}
