use crate::process_freezer::ProcessFreezer;
use gcc_core::{GccError, Result};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MumbleStatus {
    pub installed: bool,
    pub running: bool,
    pub install_path: Option<String>,
}

/// Detects whether Mumble is installed on Windows and whether `mumble.exe` is active.
pub fn detect_mumble() -> MumbleStatus {
    let install_path = find_mumble_exe().map(|p| p.to_string_lossy().into_owned());
    let installed = install_path.is_some();

    let running = ProcessFreezer::new()
        .enumerate_running_processes()
        .map(|procs| {
            procs
                .iter()
                .any(|(_, exe)| exe.eq_ignore_ascii_case("mumble.exe"))
        })
        .unwrap_or(false);

    MumbleStatus {
        installed,
        running,
        install_path,
    }
}

/// Launches the installed Mumble client without elevating privileges.
pub fn launch_mumble() -> Result<u32> {
    if let Some(exe) = find_mumble_exe() {
        let child = std::process::Command::new(exe)
            .spawn()
            .map_err(|e| GccError::Launch(format!("Failed to launch Mumble: {}", e)))?;
        return Ok(child.id());
    }

    #[cfg(target_os = "windows")]
    {
        let child = std::process::Command::new("cmd")
            .args(["/C", "start", "", "mumble://"])
            .spawn()
            .map_err(|e| GccError::Launch(format!("Mumble not found: {}", e)))?;
        Ok(child.id())
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err(GccError::Launch(
            "Mumble Windows launcher called on non-Windows host".into(),
        ))
    }
}

fn find_mumble_exe() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    for env_key in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
        if let Ok(base) = std::env::var(env_key) {
            let root = PathBuf::from(base);
            candidates.push(root.join("Mumble").join("client").join("mumble.exe"));
            candidates.push(root.join("Mumble").join("mumble.exe"));
        }
    }
    candidates.into_iter().find(|p| p.is_file())
}
