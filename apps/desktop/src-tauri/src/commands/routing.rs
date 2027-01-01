use gcc_routing::{BootRouter, OSHandoffTarget, SystemRouter};

#[tauri::command]
pub fn get_current_os() -> String {
    match SystemRouter.detect_active_os() {
        Some(OSHandoffTarget::Windows) => "Windows".into(),
        Some(OSHandoffTarget::BazziteLinux) => "Bazzite Linux".into(),
        None => "Unsupported operating system".into(),
    }
}

#[tauri::command]
pub fn request_os_reboot(target_os: String, confirmation: String) -> Result<String, String> {
    if confirmation != "RESTART" {
        return Err("Restart confirmation is required.".into());
    }
    let target = match target_os.as_str() {
        "Windows" => OSHandoffTarget::Windows,
        "Bazzite Linux" => OSHandoffTarget::BazziteLinux,
        _ => return Err("Unsupported restart target.".into()),
    };
    SystemRouter
        .schedule_reboot(target)
        .map_err(|error| error.to_string())?;
    Ok("Restart requested.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_missing_confirmation_and_unknown_target() {
        assert!(request_os_reboot("Bazzite Linux".into(), String::new()).is_err());
        assert!(request_os_reboot("unknown".into(), "RESTART".into()).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn detects_windows_host() {
        assert_eq!(get_current_os(), "Windows");
    }
}
