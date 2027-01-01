use serde::Serialize;

#[derive(Serialize)]
pub struct Peripheral {
    name: String,
    class: String,
    status: String,
}

#[cfg(windows)]
mod native {
    use super::Peripheral;
    use std::{mem::size_of, ptr::null_mut};
    use windows_sys::Win32::{
        System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ},
        UI::Input::{
            GetRawInputDeviceInfoW, GetRawInputDeviceList, RAWINPUTDEVICELIST, RIDI_DEVICENAME,
            RIM_TYPEHID, RIM_TYPEKEYBOARD, RIM_TYPEMOUSE,
        },
    };
    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }
    fn registry_name(path: &str) -> Option<String> {
        let parts: Vec<_> = path.split('#').take(3).collect();
        if parts.len() != 3 {
            return None;
        }
        let bus = parts[0].rsplit('\\').next()?;
        if !matches!(bus, "HID" | "USB" | "ACPI" | "ROOT" | "BTHENUM") {
            return None;
        }
        let key = wide(&format!(
            "SYSTEM\\CurrentControlSet\\Enum\\{bus}\\{}\\{}",
            parts[1], parts[2]
        ));
        for field in ["FriendlyName", "DeviceDesc"] {
            let field = wide(field);
            let mut data = [0u16; 512];
            let mut bytes = (data.len() * 2) as u32;
            let result = unsafe {
                RegGetValueW(
                    HKEY_LOCAL_MACHINE,
                    key.as_ptr(),
                    field.as_ptr(),
                    RRF_RT_REG_SZ,
                    null_mut(),
                    data.as_mut_ptr().cast(),
                    &mut bytes,
                )
            };
            if result == 0 {
                let end = data.iter().position(|v| *v == 0).unwrap_or(data.len());
                let value = String::from_utf16_lossy(&data[..end]);
                let name = value.rsplit(';').next().unwrap_or("").trim();
                if !name.is_empty() && !name.starts_with('@') {
                    return Some(name.to_owned());
                }
            }
        }
        None
    }
    pub fn list() -> Result<Vec<Peripheral>, String> {
        let size = size_of::<RAWINPUTDEVICELIST>() as u32;
        for _ in 0..3 {
            let mut count = 0;
            if unsafe { GetRawInputDeviceList(null_mut(), &mut count, size) } == u32::MAX {
                return Err("Windows could not enumerate input devices.".into());
            }
            if count == 0 {
                return Ok(vec![]);
            }
            let mut entries = vec![RAWINPUTDEVICELIST::default(); count as usize];
            let read = unsafe { GetRawInputDeviceList(entries.as_mut_ptr(), &mut count, size) };
            if read == u32::MAX {
                continue;
            }
            entries.truncate(read as usize);
            let mut result = Vec::new();
            for entry in entries {
                let class = match entry.dwType {
                    RIM_TYPEMOUSE => "Mouse",
                    RIM_TYPEKEYBOARD => "Keyboard",
                    RIM_TYPEHID => "HID",
                    _ => continue,
                };
                let mut len = 0;
                unsafe {
                    GetRawInputDeviceInfoW(entry.hDevice, RIDI_DEVICENAME, null_mut(), &mut len);
                }
                if len == 0 || len > 32768 {
                    continue;
                }
                let mut name = vec![0u16; len as usize + 1];
                let read = unsafe {
                    GetRawInputDeviceInfoW(
                        entry.hDevice,
                        RIDI_DEVICENAME,
                        name.as_mut_ptr().cast(),
                        &mut len,
                    )
                };
                if read == u32::MAX {
                    continue;
                }
                let end = name.iter().position(|v| *v == 0).unwrap_or(name.len());
                let path = String::from_utf16_lossy(&name[..end]);
                let fallback = if class == "HID" {
                    "HID input device"
                } else {
                    class
                };
                result.push(Peripheral {
                    name: registry_name(&path).unwrap_or_else(|| fallback.to_owned()),
                    class: class.to_owned(),
                    status: "Connected".into(),
                });
            }
            return Ok(result);
        }
        Err("Input devices changed during discovery. Refresh to try again.".into())
    }
}

#[tauri::command]
pub fn devices_list() -> Result<Vec<Peripheral>, String> {
    #[cfg(windows)]
    {
        native::list()
    }
    #[cfg(not(windows))]
    {
        Err("Peripheral enumeration is currently available on Windows.".into())
    }
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn enumerate_input_devices_without_modifying_them() {
        for device in super::devices_list().expect("input enumeration failed") {
            assert!(!device.name.is_empty());
            assert!(matches!(
                device.class.as_str(),
                "Mouse" | "Keyboard" | "HID"
            ));
        }
    }
}
