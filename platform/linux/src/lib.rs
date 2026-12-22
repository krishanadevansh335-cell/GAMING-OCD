// Linux/Bazzite adapter: systemd-boot next-boot, GameScope integration
use gcc_core::Result;

pub fn is_linux_gaming_environment() -> bool {
    cfg!(target_os = "linux")
}

/// Lists running processes as `(pid, executable_name)` pairs by reading `/proc`.
///
/// This mirrors `platform_windows::ProcessFreezer::enumerate_running_processes`
/// closely enough that callers (e.g. confirming a Steam/Epic/Heroic store handoff
/// actually started the game, or GCC's game-mode process watcher) can use either
/// platform's result the same way. Unreadable or vanished `/proc/<pid>` entries
/// (permission denied, or the process exited mid-scan) are skipped rather than
/// failing the whole scan, since `/proc` is inherently a live, racy snapshot.
pub fn enumerate_running_processes() -> Result<Vec<(u32, String)>> {
    #[cfg(target_os = "linux")]
    {
        let mut processes = Vec::new();
        let entries = match std::fs::read_dir("/proc") {
            Ok(entries) => entries,
            Err(error) => {
                return Err(gcc_core::GccError::Platform(format!(
                    "Could not read /proc: {error}"
                )))
            }
        };
        for entry in entries.flatten() {
            let file_name = entry.file_name();
            let Some(pid_str) = file_name.to_str() else {
                continue;
            };
            let Ok(pid) = pid_str.parse::<u32>() else {
                continue;
            };
            if let Some(exe_name) = process_executable_name(pid) {
                processes.push((pid, exe_name));
            }
        }
        Ok(processes)
    }
    #[cfg(not(target_os = "linux"))]
    {
        Ok(vec![])
    }
}

/// Resolves the executable file name for a running `pid`, preferring the
/// `/proc/<pid>/exe` symlink target (the real binary path) and falling back to
/// `/proc/<pid>/comm` (always present for live processes, but truncated to 15
/// bytes and unavailable for the symlink target of kernel threads or processes
/// owned by another user).
#[cfg(target_os = "linux")]
fn process_executable_name(pid: u32) -> Option<String> {
    let exe_link = format!("/proc/{pid}/exe");
    if let Ok(target) = std::fs::read_link(&exe_link) {
        if let Some(name) = target.file_name().and_then(|n| n.to_str()) {
            return Some(name.to_owned());
        }
    }
    let comm_path = format!("/proc/{pid}/comm");
    std::fs::read_to_string(comm_path)
        .ok()
        .map(|comm| comm.trim_end_matches('\n').to_owned())
        .filter(|name| !name.is_empty())
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn finds_the_current_process_by_pid() {
        let pid = std::process::id();
        let processes = enumerate_running_processes().unwrap();
        assert!(
            processes.iter().any(|(found_pid, _)| *found_pid == pid),
            "expected to find our own pid {pid} in {processes:?}"
        );
    }

    #[test]
    fn resolves_our_own_executable_name() {
        let pid = std::process::id();
        let name = process_executable_name(pid);
        assert!(name.is_some(), "expected an executable name for our own pid");
    }
}
