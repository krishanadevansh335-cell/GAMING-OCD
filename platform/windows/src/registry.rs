use gcc_core::{GccError, Result};
use serde::{Deserialize, Serialize};
use std::ffi::c_void;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum RegistryHive {
    Hkcu,
    Hklm,
}

impl RegistryHive {
    pub fn parse(s: &str) -> Result<Self> {
        match s.trim().to_uppercase().as_str() {
            "HKCU" | "HKEY_CURRENT_USER" => Ok(Self::Hkcu),
            "HKLM" | "HKEY_LOCAL_MACHINE" => Ok(Self::Hklm),
            other => Err(GccError::Platform(format!(
                "Unsupported registry hive: {}",
                other
            ))),
        }
    }

    #[cfg(target_os = "windows")]
    fn as_hkey(&self) -> isize {
        match self {
            Self::Hkcu => 0x8000_0001u32 as isize,
            Self::Hklm => 0x8000_0002u32 as isize,
        }
    }
}

/// Reads a `REG_DWORD` value from Windows Registry, returning `Ok(None)` if the key or value is absent.
pub fn read_dword(hive: &RegistryHive, subkey: &str, value_name: &str) -> Result<Option<u32>> {
    #[cfg(target_os = "windows")]
    unsafe {
        let subkey_w = to_wide(subkey);
        let name_w = to_wide(value_name);
        let mut hkey: *mut c_void = std::ptr::null_mut();
        const KEY_READ: u32 = 0x20019;

        let open_res = RegOpenKeyExW(hive.as_hkey(), subkey_w.as_ptr(), 0, KEY_READ, &mut hkey);
        if open_res != 0 {
            return Ok(None);
        }

        let mut data: u32 = 0;
        let mut data_size: u32 = std::mem::size_of::<u32>() as u32;
        let mut val_type: u32 = 0;
        let query_res = RegQueryValueExW(
            hkey,
            name_w.as_ptr(),
            std::ptr::null_mut(),
            &mut val_type,
            &mut data as *mut u32 as *mut u8,
            &mut data_size,
        );
        RegCloseKey(hkey);

        if query_res == 0 {
            Ok(Some(data))
        } else {
            Ok(None)
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (hive, subkey, value_name);
        Ok(None)
    }
}

/// Writes a `REG_DWORD` value to Windows Registry (creating the subkey if needed).
pub fn write_dword(hive: &RegistryHive, subkey: &str, value_name: &str, data: u32) -> Result<()> {
    #[cfg(target_os = "windows")]
    unsafe {
        let subkey_w = to_wide(subkey);
        let name_w = to_wide(value_name);
        let mut hkey: *mut c_void = std::ptr::null_mut();
        const KEY_WRITE: u32 = 0x20006;
        const REG_DWORD: u32 = 4;

        let create_res = RegCreateKeyExW(
            hive.as_hkey(),
            subkey_w.as_ptr(),
            0,
            std::ptr::null(),
            0,
            KEY_WRITE,
            std::ptr::null(),
            &mut hkey,
            std::ptr::null_mut(),
        );
        if create_res != 0 {
            return Err(GccError::Platform(format!(
                "RegCreateKeyExW({}) failed with {}",
                subkey, create_res
            )));
        }

        let set_res = RegSetValueExW(
            hkey,
            name_w.as_ptr(),
            0,
            REG_DWORD,
            &data as *const u32 as *const u8,
            std::mem::size_of::<u32>() as u32,
        );
        RegCloseKey(hkey);

        if set_res == 0 {
            Ok(())
        } else {
            Err(GccError::Platform(format!(
                "RegSetValueExW({}) failed with {}",
                value_name, set_res
            )))
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (hive, subkey, value_name, data);
        Ok(())
    }
}

#[cfg(target_os = "windows")]
fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(target_os = "windows")]
#[link(name = "advapi32")]
extern "system" {
    fn RegOpenKeyExW(
        hKey: isize,
        lpSubKey: *const u16,
        ulOptions: u32,
        samDesired: u32,
        phkResult: *mut *mut c_void,
    ) -> i32;
    fn RegCreateKeyExW(
        hKey: isize,
        lpSubKey: *const u16,
        Reserved: u32,
        lpClass: *const u16,
        dwOptions: u32,
        samDesired: u32,
        lpSecurityAttributes: *const c_void,
        phkResult: *mut *mut c_void,
        lpdwDisposition: *mut u32,
    ) -> i32;
    fn RegQueryValueExW(
        hKey: *mut c_void,
        lpValueName: *const u16,
        lpReserved: *mut u32,
        lpType: *mut u32,
        lpData: *mut u8,
        lpcbData: *mut u32,
    ) -> i32;
    fn RegSetValueExW(
        hKey: *mut c_void,
        lpValueName: *const u16,
        Reserved: u32,
        dwType: u32,
        lpData: *const u8,
        cbData: u32,
    ) -> i32;
    fn RegCloseKey(hKey: *mut c_void) -> i32;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_existing_hkcu_environment_or_absent() {
        let res = read_dword(
            &RegistryHive::Hkcu,
            r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize",
            "AppsUseLightTheme",
        );
        assert!(res.is_ok());
    }
}
