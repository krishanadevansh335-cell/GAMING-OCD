pub mod whitelist;
pub mod process_freezer;

pub use process_freezer::{ProcessFreezer, SuspendedSession};
pub use whitelist::ProcessWhitelist;

pub fn is_windows_gaming_environment() -> bool {
    cfg!(target_os = "windows")
}
