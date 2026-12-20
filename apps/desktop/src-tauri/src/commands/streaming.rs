use serde::Serialize;
use std::path::PathBuf;
use std::process::Command;

#[derive(Serialize)]
pub struct ObsStatus {
    available: bool,
    installation: Option<String>,
}

enum ObsInstallation {
    Executable(PathBuf),
    Flatpak,
}

fn find_obs() -> Option<ObsInstallation> {
    #[cfg(target_os = "windows")]
    for variable in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(root) = std::env::var_os(variable) {
            let path = PathBuf::from(root).join("obs-studio/bin/64bit/obs64.exe");
            if path.is_file() {
                return Some(ObsInstallation::Executable(path));
            }
        }
    }
    let executable = if cfg!(target_os = "windows") {
        "obs64.exe"
    } else {
        "obs"
    };
    if let Some(paths) = std::env::var_os("PATH") {
        for directory in std::env::split_paths(&paths) {
            let path = directory.join(executable);
            if path.is_file() {
                return Some(ObsInstallation::Executable(path));
            }
        }
    }
    #[cfg(target_os = "linux")]
    if Command::new("flatpak")
        .args(["info", "com.obsproject.Studio"])
        .output()
        .is_ok_and(|output| output.status.success())
    {
        return Some(ObsInstallation::Flatpak);
    }
    None
}

#[tauri::command]
pub fn get_obs_status() -> ObsStatus {
    let installation = find_obs().map(|obs| match obs {
        ObsInstallation::Executable(path) => path.display().to_string(),
        ObsInstallation::Flatpak => "OBS Studio (Flatpak)".to_owned(),
    });
    ObsStatus {
        available: installation.is_some(),
        installation,
    }
}

#[tauri::command]
pub fn open_obs(mode: String) -> Result<(), String> {
    let args: &[&str] = match mode.as_str() {
        "open" => &[],
        "stream" => &["--startstreaming"],
        "record" => &["--startrecording"],
        _ => return Err("Unknown OBS action.".into()),
    };
    let mut command =
        match find_obs().ok_or("OBS Studio was not found in its default location or PATH.")? {
            ObsInstallation::Executable(path) => {
                let mut command = Command::new(&path);
                if let Some(parent) = path.parent() {
                    command.current_dir(parent);
                }
                command
            }
            ObsInstallation::Flatpak => {
                let mut command = Command::new("flatpak");
                command.args(["run", "com.obsproject.Studio"]);
                command
            }
        };
    command
        .args(args)
        .spawn()
        .map_err(|e| format!("Could not open OBS Studio: {e}"))?;
    Ok(())
}
