use serde::Serialize;

#[derive(Serialize)]
pub struct DisplayInfo {
    id: String,
    name: String,
    primary: bool,
    width: u32,
    height: u32,
    hz: u32,
    rates: Vec<u32>,
}

#[cfg(windows)]
mod native {
    use super::DisplayInfo;
    use std::{
        mem::size_of,
        ptr::{null, null_mut},
        sync::{Mutex, OnceLock},
        time::Duration,
    };
    use uuid::Uuid;
    use windows_sys::Win32::Graphics::Gdi::*;

    struct Pending {
        id: String,
        device: Vec<u16>,
        previous: DEVMODEW,
        next: DEVMODEW,
    }
    static PENDING: OnceLock<Mutex<Option<Pending>>> = OnceLock::new();
    fn pending() -> &'static Mutex<Option<Pending>> {
        PENDING.get_or_init(Default::default)
    }
    fn wide_string(value: &[u16]) -> String {
        String::from_utf16_lossy(
            &value[..value.iter().position(|c| *c == 0).unwrap_or(value.len())],
        )
    }
    fn wide(value: &str) -> Vec<u16> {
        value.encode_utf16().chain(Some(0)).collect()
    }
    fn mode(device: &[u16], index: u32) -> Option<DEVMODEW> {
        let mut m = DEVMODEW::default();
        m.dmSize = size_of::<DEVMODEW>() as u16;
        (unsafe { EnumDisplaySettingsW(device.as_ptr(), index, &mut m) } != 0).then_some(m)
    }
    pub fn list() -> Result<Vec<DisplayInfo>, String> {
        let mut result = Vec::new();
        for index in 0..64 {
            let mut d = DISPLAY_DEVICEW::default();
            d.cb = size_of::<DISPLAY_DEVICEW>() as u32;
            if unsafe { EnumDisplayDevicesW(null(), index, &mut d, 0) } == 0 {
                break;
            }
            if d.StateFlags & DISPLAY_DEVICE_ATTACHED_TO_DESKTOP == 0
                || d.StateFlags & DISPLAY_DEVICE_MIRRORING_DRIVER != 0
            {
                continue;
            }
            let id = wide_string(&d.DeviceName);
            let device = wide(&id);
            let Some(current) = mode(&device, ENUM_CURRENT_SETTINGS) else {
                continue;
            };
            let mut rates = Vec::new();
            for i in 0..4096 {
                let Some(m) = mode(&device, i) else { break };
                if m.dmPelsWidth == current.dmPelsWidth
                    && m.dmPelsHeight == current.dmPelsHeight
                    && m.dmBitsPerPel == current.dmBitsPerPel
                    && m.dmDisplayFrequency > 1
                {
                    rates.push(m.dmDisplayFrequency);
                }
            }
            rates.sort_unstable();
            rates.dedup();
            let mut monitor = DISPLAY_DEVICEW::default();
            monitor.cb = size_of::<DISPLAY_DEVICEW>() as u32;
            let name = if unsafe { EnumDisplayDevicesW(device.as_ptr(), 0, &mut monitor, 0) } != 0 {
                wide_string(&monitor.DeviceString)
            } else {
                wide_string(&d.DeviceString)
            };
            result.push(DisplayInfo {
                id,
                name,
                primary: d.StateFlags & DISPLAY_DEVICE_PRIMARY_DEVICE != 0,
                width: current.dmPelsWidth,
                height: current.dmPelsHeight,
                hz: current.dmDisplayFrequency,
                rates,
            });
        }
        Ok(result)
    }
    fn change(device: &[u16], m: &DEVMODEW, flags: u32) -> Result<(), String> {
        let result =
            unsafe { ChangeDisplaySettingsExW(device.as_ptr(), m, null_mut(), flags, null()) };
        if result == DISP_CHANGE_SUCCESSFUL {
            Ok(())
        } else {
            Err(format!("Windows rejected the display mode ({result})."))
        }
    }
    pub fn revert(id: Option<&str>) -> Result<(), String> {
        let mut lock = pending().lock().map_err(|e| e.to_string())?;
        if let Some(p) = lock.as_ref() {
            if id.is_some_and(|id| id != p.id) {
                return Ok(());
            }
            change(&p.device, &p.previous, 0)?;
            *lock = None;
        }
        Ok(())
    }
    pub fn apply(id: String, hz: u32) -> Result<String, String> {
        let mut lock = pending().lock().map_err(|e| e.to_string())?;
        if lock.is_some() {
            return Err("Confirm or revert the pending display change first.".into());
        }
        let info = list()?
            .into_iter()
            .find(|d| d.id == id)
            .ok_or("Display not found.")?;
        if !info.rates.contains(&hz) {
            return Err("Refresh rate is not supported at this resolution.".into());
        }
        let device = wide(&id);
        let previous =
            mode(&device, ENUM_CURRENT_SETTINGS).ok_or("Could not read current display mode.")?;
        let mut next = previous;
        next.dmDisplayFrequency = hz;
        next.dmFields |= DM_DISPLAYFREQUENCY;
        change(&device, &next, CDS_TEST)?;
        change(&device, &next, 0)?;
        let token = Uuid::new_v4().to_string();
        *lock = Some(Pending {
            id: token.clone(),
            device,
            previous,
            next,
        });
        let timeout_token = token.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(15));
            if let Err(error) = revert(Some(&timeout_token)) {
                eprintln!("Display revert failed: {error}");
            }
        });
        Ok(token)
    }
    pub fn confirm(id: String) -> Result<(), String> {
        let mut lock = pending().lock().map_err(|e| e.to_string())?;
        if lock.as_ref().is_some_and(|p| p.id == id) {
            let p = lock.as_ref().unwrap();
            change(&p.device, &p.next, CDS_UPDATEREGISTRY)?;
            *lock = None;
            Ok(())
        } else {
            Err("The display change has already expired.".into())
        }
    }
}

#[tauri::command]
pub fn display_list() -> Result<Vec<DisplayInfo>, String> {
    #[cfg(windows)]
    {
        native::list()
    }
    #[cfg(not(windows))]
    {
        Err("Display controls are currently available on Windows.".into())
    }
}
#[tauri::command]
pub fn display_apply(id: String, hz: u32) -> Result<String, String> {
    #[cfg(windows)]
    {
        native::apply(id, hz)
    }
    #[cfg(not(windows))]
    {
        let _ = (id, hz);
        Err("Display controls are currently available on Windows.".into())
    }
}
#[tauri::command]
pub fn display_confirm(id: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        native::confirm(id)
    }
    #[cfg(not(windows))]
    {
        let _ = id;
        Err("Display controls are currently available on Windows.".into())
    }
}
#[tauri::command]
pub fn display_revert(id: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        native::revert(Some(&id))
    }
    #[cfg(not(windows))]
    {
        let _ = id;
        Err("Display controls are currently available on Windows.".into())
    }
}
pub fn revert_on_exit() {
    #[cfg(windows)]
    if let Err(error) = native::revert(None) {
        eprintln!("Display revert failed: {error}");
    }
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn enumerate_connected_displays_without_changing_settings() {
        let displays = super::display_list().expect("display enumeration failed");
        for display in displays {
            assert!(!display.id.is_empty());
            assert!(display.width > 0 && display.height > 0);
            assert!(display.rates.windows(2).all(|pair| pair[0] < pair[1]));
        }
    }
}
