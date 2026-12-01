pub mod config;
pub mod process_freezer;
pub mod whitelist;

pub use config::GameModeConfig;
pub use process_freezer::{ProcessFreezer, SuspendedSession};
pub use whitelist::ProcessWhitelist;

pub fn is_windows_gaming_environment() -> bool {
    cfg!(target_os = "windows")
}
