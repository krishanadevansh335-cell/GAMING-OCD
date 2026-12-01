pub mod audio;
pub mod config;
pub mod mumble;
pub mod process_freezer;
pub mod whitelist;

pub use audio::{list_windows_audio_devices, AudioDeviceInfo};
pub use config::GameModeConfig;
pub use mumble::{detect_mumble, launch_mumble, MumbleStatus};
pub use process_freezer::{ProcessFreezer, SuspendedSession};
pub use whitelist::ProcessWhitelist;

pub fn is_windows_gaming_environment() -> bool {
    cfg!(target_os = "windows")
}
