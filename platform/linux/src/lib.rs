use gcc_core::Result;
use std::fs;

/// Identify Bazzite from its OS release metadata without changing the system image.
pub fn is_bazzite_release(release: &str) -> bool {
    release.lines().any(|line| {
        line.split_once('=').is_some_and(|(key, value)| {
            key.trim() == "ID"
                && value
                    .trim()
                    .trim_matches(['\'', '"'])
                    .eq_ignore_ascii_case("bazzite")
        })
    })
}

pub fn is_bazzite() -> bool {
    cfg!(target_os = "linux")
        && fs::read_to_string("/etc/os-release")
            .or_else(|_| fs::read_to_string("/usr/lib/os-release"))
            .is_ok_and(|release| is_bazzite_release(&release))
}

/// Enumerates process IDs and executable-like names without requiring procfs
/// permissions beyond the caller's normal read access. Restricted processes
/// are skipped; one inaccessible process does not fail the snapshot.
pub fn enumerate_running_processes() -> Result<Vec<(u32, Vec<String>)>> {
    let mut processes = Vec::new();
    for entry in fs::read_dir("/proc")? {
        let Ok(entry) = entry else { continue };
        let Some(pid) = entry
            .file_name()
            .to_str()
            .and_then(|name| name.parse::<u32>().ok())
        else {
            continue;
        };

        let process_dir = entry.path();
        let mut names = Vec::new();
        if let Ok(comm) = fs::read_to_string(process_dir.join("comm")) {
            push_unique(&mut names, comm.trim());
        }
        if let Ok(executable) = fs::read_link(process_dir.join("exe")) {
            if let Some(name) = executable.file_name().and_then(|name| name.to_str()) {
                push_unique(&mut names, name);
            }
        }
        if let Ok(command_line) = fs::read(process_dir.join("cmdline")) {
            for argument in command_line.split(|byte| *byte == 0) {
                let argument = String::from_utf8_lossy(argument);
                if argument.to_ascii_lowercase().ends_with(".exe") {
                    if let Some(name) = executable_name(&argument) {
                        push_unique(&mut names, name);
                    }
                }
            }
        }
        if !names.is_empty() {
            processes.push((pid, names));
        }
    }
    Ok(processes)
}

fn executable_name(value: &str) -> Option<&str> {
    value
        .trim_matches(['"', '\''])
        .rsplit(['/', '\\'])
        .next()
        .filter(|name| !name.is_empty())
}

fn push_unique(names: &mut Vec<String>, name: &str) {
    if !name.is_empty()
        && !names
            .iter()
            .any(|current| current.eq_ignore_ascii_case(name))
    {
        names.push(name.to_owned());
    }
}

/// Linux/Bazzite adapter: systemd-boot next-boot, GameScope integration
pub fn is_linux_gaming_environment() -> bool {
    cfg!(target_os = "linux")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_only_bazzite_id() {
        assert!(is_bazzite_release("NAME=Linux\nID=\"bazzite\""));
        assert!(!is_bazzite_release("ID=fedora\nID_LIKE=bazzite"));
    }

    #[test]
    fn executable_name_handles_windows_and_unix_paths() {
        assert_eq!(executable_name("/games/Apex.exe"), Some("Apex.exe"));
        assert_eq!(executable_name(r"C:\Games\Apex.exe"), Some("Apex.exe"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn process_snapshot_contains_the_current_process_and_executable() {
        let current_pid = std::process::id();
        let current_executable = std::env::current_exe()
            .unwrap()
            .file_name()
            .unwrap()
            .to_string_lossy()
            .to_string();
        let processes = enumerate_running_processes().unwrap();
        let current = processes
            .iter()
            .find(|(pid, _)| *pid == current_pid)
            .expect("procfs snapshot should include the test process");
        assert!(current
            .1
            .iter()
            .any(|name| name.eq_ignore_ascii_case(&current_executable)));
    }
}
