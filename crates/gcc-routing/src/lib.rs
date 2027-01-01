use gcc_core::{GccError, Result};
use serde::{Deserialize, Serialize};
use std::process::Command;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OSHandoffTarget {
    Windows,
    BazziteLinux,
}

pub trait BootRouter: Send + Sync {
    fn detect_active_os(&self) -> Option<OSHandoffTarget>;
    fn schedule_reboot(&self, target: OSHandoffTarget) -> Result<()>;
}

pub struct SystemRouter;

fn failure(message: impl Into<String>) -> GccError {
    GccError::Platform(message.into())
}

fn output(command: &mut Command) -> Result<String> {
    let result = command.output().map_err(|e| failure(e.to_string()))?;
    if !result.status.success() {
        return Err(failure(format!(
            "Boot manager command failed: {}",
            String::from_utf8_lossy(&result.stderr).trim()
        )));
    }
    Ok(String::from_utf8_lossy(&result.stdout).into_owned())
}

#[cfg(windows)]
fn windows_tool(name: &str) -> Result<std::path::PathBuf> {
    let root = std::env::var_os("SystemRoot")
        .ok_or_else(|| failure("Windows system directory unavailable"))?;
    Ok(std::path::PathBuf::from(root).join("System32").join(name))
}

// Firmware enumeration contains separate blocks. Accept only an unambiguous
// Bazzite-labelled entry with a syntactically valid identifier.
pub fn bazzite_firmware_id(text: &str) -> Option<String> {
    let normalized = text.replace("\r\n", "\n");
    let mut matches = normalized.split("\n\n").filter_map(|block| {
        if !block.to_ascii_lowercase().contains("bazzite") {
            return None;
        }
        block
            .split_whitespace()
            .find(|word| {
                let s = word.trim_matches(['{', '}']);
                word.starts_with('{')
                    && word.ends_with('}')
                    && s.len() == 36
                    && s.chars().enumerate().all(|(i, c)| {
                        if [8, 13, 18, 23].contains(&i) {
                            c == '-'
                        } else {
                            c.is_ascii_hexdigit()
                        }
                    })
            })
            .map(str::to_owned)
    });
    let id = matches.next()?;
    if matches.next().is_some() {
        return None;
    }
    Some(id)
}

pub fn windows_loader_id(json: &str) -> Option<String> {
    let entries: Vec<serde_json::Value> = serde_json::from_str(json).ok()?;
    let mut ids = entries.iter().filter_map(|entry| {
        let id = entry.get("id")?.as_str()?;
        // systemd-boot's automatically discovered Windows entry.
        (id == "auto-windows").then(|| id.to_owned())
    });
    let id = ids.next()?;
    if ids.next().is_some() {
        return None;
    }
    Some(id)
}

// Refuse to overwrite a pending firmware selection. Require recognizable
// English output so an unfamiliar localized listing fails closed.
pub fn firmware_sequence_is_clear(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    lower.contains("firmware boot manager")
        && lower.contains("displayorder")
        && !lower.contains("bootsequence")
}

impl BootRouter for SystemRouter {
    fn detect_active_os(&self) -> Option<OSHandoffTarget> {
        if cfg!(windows) {
            Some(OSHandoffTarget::Windows)
        } else {
            #[cfg(target_os = "linux")]
            if platform_linux::is_bazzite() {
                return Some(OSHandoffTarget::BazziteLinux);
            }
            None
        }
    }

    fn schedule_reboot(&self, target: OSHandoffTarget) -> Result<()> {
        let current = self
            .detect_active_os()
            .ok_or_else(|| failure("This operating system is not supported for handoff."))?;
        if current == target {
            return Err(failure("The target operating system is already running."));
        }
        #[cfg(windows)]
        {
            let listing =
                output(Command::new(windows_tool("bcdedit.exe")?).args(["/enum", "firmware"]))?;
            let id = bazzite_firmware_id(&listing).ok_or_else(|| {
                failure("No unique Bazzite firmware entry was found. Use your firmware boot menu.")
            })?;
            let manager =
                output(Command::new(windows_tool("bcdedit.exe")?).args(["/enum", "{fwbootmgr}"]))?;
            if !firmware_sequence_is_clear(&manager) {
                return Err(failure("A pending boot selection exists or the firmware listing could not be verified. Use your firmware boot menu."));
            }
            output(Command::new(windows_tool("bcdedit.exe")?).args([
                "/set",
                "{fwbootmgr}",
                "bootsequence",
                &id,
            ]))?;
            let reboot = Command::new(windows_tool("shutdown.exe")?)
                .args(["/r", "/t", "0"])
                .status();
            if !matches!(reboot, Ok(status) if status.success()) {
                let _ = Command::new(windows_tool("bcdedit.exe")?)
                    .args(["/deletevalue", "{fwbootmgr}", "bootsequence"])
                    .status();
                return Err(failure(
                    "Reboot could not be started. Check the firmware boot menu before restarting.",
                ));
            }
            Ok(())
        }
        #[cfg(target_os = "linux")]
        {
            for path in [
                "/sys/firmware/efi/efivars/LoaderEntryOneShot-4a67b082-0a4c-41cf-b6c7-440b29bb8c4f",
                "/sys/firmware/efi/efivars/BootNext-8be4df61-93ca-11d2-aa0d-00e098032b8c",
            ] {
                if std::path::Path::new(path)
                    .try_exists()
                    .map_err(|e| failure(e.to_string()))?
                {
                    return Err(failure("A one-time boot selection is already pending. Use your firmware boot menu."));
                }
            }
            let listing = output(Command::new("/usr/bin/bootctl").args(["list", "--json=short"]))?;
            let id = windows_loader_id(&listing).ok_or_else(|| {
                failure("No Windows systemd-boot entry was found. Use your firmware boot menu.")
            })?;
            output(
                Command::new("/usr/bin/systemctl")
                    .arg(format!("--boot-loader-entry={id}"))
                    .arg("reboot"),
            )?;
            Ok(())
        }
        #[cfg(not(any(windows, target_os = "linux")))]
        {
            let _ = target;
            Err(failure("Boot handoff is unavailable on this platform."))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn firmware_requires_unique_bazzite_guid() {
        let entry = "identifier {12345678-1234-1234-1234-123456789abc}\ndescription Bazzite";
        assert!(bazzite_firmware_id(entry).is_some());
        assert!(bazzite_firmware_id(&format!("{entry}\n\n{entry}")).is_none());
        assert!(bazzite_firmware_id("description Bazzite").is_none());
    }
    #[test]
    fn loader_requires_windows_entry() {
        assert_eq!(
            windows_loader_id(r#"[{"id":"auto-windows"}]"#).as_deref(),
            Some("auto-windows")
        );
        assert!(windows_loader_id(r#"[{"id":"other"}]"#).is_none());
    }
    #[test]
    fn firmware_guard_rejects_pending_or_unrecognized_state() {
        assert!(firmware_sequence_is_clear(
            "Firmware Boot Manager\ndisplayorder {bootmgr}"
        ));
        assert!(!firmware_sequence_is_clear(
            "Firmware Boot Manager\ndisplayorder x\nbootsequence y"
        ));
        assert!(!firmware_sequence_is_clear("unrecognized output"));
    }
}
