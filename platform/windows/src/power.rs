use gcc_core::{GccError, Result};
use serde::{Deserialize, Serialize};
use std::ffi::c_void;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PowerSource {
    Ac,
    Battery,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ProcessPriorityLevel {
    Normal,
    AboveNormal,
    High,
}

/// High Performance scheme GUID: `8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c`
pub const GUID_HIGH_PERFORMANCE: [u8; 16] = [
    0xda, 0x7f, 0x5e, 0x8c, 0xbf, 0xe8, 0x96, 0x4a, 0x9a, 0x85, 0xa6, 0xe2, 0x3a, 0x8c, 0x63, 0x5c,
];

/// Ultimate Performance scheme GUID: `e9a42b02-d5df-448d-aa00-03f14749eb61`
pub const GUID_ULTIMATE_PERFORMANCE: [u8; 16] = [
    0x02, 0x2b, 0xa4, 0xe9, 0xdf, 0xd5, 0x8d, 0x44, 0xaa, 0x00, 0x03, 0xf1, 0x47, 0x49, 0xeb, 0x61,
];

pub fn guid_to_string(guid: &[u8; 16]) -> String {
    let d1 = u32::from_le_bytes([guid[0], guid[1], guid[2], guid[3]]);
    let d2 = u16::from_le_bytes([guid[4], guid[5]]);
    let d3 = u16::from_le_bytes([guid[6], guid[7]]);
    format!(
        "{:08x}-{:04x}-{:04x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        d1, d2, d3, guid[8], guid[9], guid[10], guid[11], guid[12], guid[13], guid[14], guid[15]
    )
}

pub fn parse_guid_string(s: &str) -> Option<[u8; 16]> {
    let hex: String = s.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    if hex.len() != 32 {
        return None;
    }
    let d1 = u32::from_str_radix(&hex[0..8], 16).ok()?;
    let d2 = u16::from_str_radix(&hex[8..12], 16).ok()?;
    let d3 = u16::from_str_radix(&hex[12..16], 16).ok()?;
    let mut out = [0u8; 16];
    out[0..4].copy_from_slice(&d1.to_le_bytes());
    out[4..6].copy_from_slice(&d2.to_le_bytes());
    out[6..8].copy_from_slice(&d3.to_le_bytes());
    for i in 0..8 {
        let start = 16 + i * 2;
        out[8 + i] = u8::from_str_radix(&hex[start..start + 2], 16).ok()?;
    }
    Some(out)
}

pub fn detect_power_source() -> PowerSource {
    #[cfg(target_os = "windows")]
    unsafe {
        #[repr(C)]
        struct SystemPowerStatus {
            ac_line_status: u8,
            battery_flag: u8,
            battery_life_percent: u8,
            system_status_flag: u8,
            battery_life_time: u32,
            battery_full_life_time: u32,
        }
        extern "system" {
            fn GetSystemPowerStatus(lpSystemPowerStatus: *mut SystemPowerStatus) -> i32;
        }
        let mut sps: SystemPowerStatus = std::mem::zeroed();
        if GetSystemPowerStatus(&mut sps) != 0 {
            return match sps.ac_line_status {
                1 => PowerSource::Ac,
                0 => PowerSource::Battery,
                _ => PowerSource::Unknown,
            };
        }
    }
    PowerSource::Unknown
}

pub fn get_active_power_scheme() -> Result<String> {
    #[cfg(target_os = "windows")]
    unsafe {
        let mut guid_ptr: *mut [u8; 16] = std::ptr::null_mut();
        let status = PowerGetActiveScheme(std::ptr::null_mut(), &mut guid_ptr);
        if status == 0 && !guid_ptr.is_null() {
            let guid = *guid_ptr;
            LocalFree(guid_ptr as *mut c_void);
            return Ok(guid_to_string(&guid));
        }
        Err(GccError::Platform(format!(
            "PowerGetActiveScheme failed with code {}",
            status
        )))
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err(GccError::Platform("Not running on Windows".into()))
    }
}

pub fn set_active_power_scheme(guid_str: &str) -> Result<()> {
    #[cfg(target_os = "windows")]
    unsafe {
        let guid = parse_guid_string(guid_str).ok_or_else(|| {
            GccError::Platform(format!("Invalid power scheme GUID: {}", guid_str))
        })?;
        let status = PowerSetActiveScheme(std::ptr::null_mut(), &guid);
        if status == 0 {
            return Ok(());
        }
        Err(GccError::Platform(format!(
            "PowerSetActiveScheme({}) failed with code {}",
            guid_str, status
        )))
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = guid_str;
        Ok(())
    }
}

/// Applies the requested process priority class (`NORMAL` default, `ABOVE_NORMAL`, or opt-in `HIGH`).
/// Never applies `REALTIME_PRIORITY_CLASS`. Returns the previous priority class value.
pub fn set_process_priority(pid: u32, level: ProcessPriorityLevel) -> Result<u32> {
    #[cfg(target_os = "windows")]
    unsafe {
        const PROCESS_SET_INFORMATION: u32 = 0x0200;
        const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
        const NORMAL_PRIORITY_CLASS: u32 = 0x00000020;
        const ABOVE_NORMAL_PRIORITY_CLASS: u32 = 0x00008000;
        const HIGH_PRIORITY_CLASS: u32 = 0x00000080;

        let handle = OpenProcess(
            PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION,
            0,
            pid,
        );
        if handle.is_null() {
            return Err(GccError::Platform(format!(
                "Failed to open PID {} for priority change",
                pid
            )));
        }

        let prev = GetPriorityClass(handle);
        let target_class = match level {
            ProcessPriorityLevel::Normal => NORMAL_PRIORITY_CLASS,
            ProcessPriorityLevel::AboveNormal => ABOVE_NORMAL_PRIORITY_CLASS,
            ProcessPriorityLevel::High => HIGH_PRIORITY_CLASS,
        };

        let ok = SetPriorityClass(handle, target_class);
        CloseHandle(handle);

        if ok != 0 {
            Ok(prev)
        } else {
            Err(GccError::Platform(format!(
                "SetPriorityClass failed for PID {}",
                pid
            )))
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (pid, level);
        Ok(0x20)
    }
}

/// Restores a raw Windows priority class value captured prior to session start.
pub fn restore_process_priority(pid: u32, raw_priority_class: u32) -> Result<()> {
    #[cfg(target_os = "windows")]
    unsafe {
        if raw_priority_class == 0 {
            return Ok(());
        }
        const PROCESS_SET_INFORMATION: u32 = 0x0200;
        let handle = OpenProcess(PROCESS_SET_INFORMATION, 0, pid);
        if handle.is_null() {
            return Ok(()); // Process already exited
        }
        let ok = SetPriorityClass(handle, raw_priority_class);
        CloseHandle(handle);
        if ok != 0 {
            Ok(())
        } else {
            Err(GccError::Platform(format!(
                "Failed to restore priority for PID {}",
                pid
            )))
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (pid, raw_priority_class);
        Ok(())
    }
}

/// Returns the 64-bit Windows FILETIME creation timestamp for `pid` so PID reuse
/// can be reliably detected across crashes and restarts.
pub fn get_process_creation_time(pid: u32) -> Option<u64> {
    #[cfg(target_os = "windows")]
    unsafe {
        #[repr(C)]
        #[derive(Default)]
        struct FileTime {
            low: u32,
            high: u32,
        }
        const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut creation = FileTime::default();
        let mut exit = FileTime::default();
        let mut kernel = FileTime::default();
        let mut user = FileTime::default();
        let ok = GetProcessTimes(
            handle,
            &mut creation as *mut FileTime as *mut c_void,
            &mut exit as *mut FileTime as *mut c_void,
            &mut kernel as *mut FileTime as *mut c_void,
            &mut user as *mut FileTime as *mut c_void,
        );
        CloseHandle(handle);
        if ok != 0 {
            Some(((creation.high as u64) << 32) | (creation.low as u64))
        } else {
            None
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = pid;
        None
    }
}

#[cfg(target_os = "windows")]
#[link(name = "powrprof")]
extern "system" {
    fn PowerGetActiveScheme(
        user_root_power_key: *mut c_void,
        active_policy_guid: *mut *mut [u8; 16],
    ) -> u32;
    fn PowerSetActiveScheme(user_root_power_key: *mut c_void, scheme_guid: *const [u8; 16]) -> u32;
}

#[cfg(target_os = "windows")]
extern "system" {
    fn LocalFree(hmem: *mut c_void) -> *mut c_void;
    fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> *mut c_void;
    fn CloseHandle(hObject: *mut c_void) -> i32;
    fn GetPriorityClass(hProcess: *mut c_void) -> u32;
    fn SetPriorityClass(hProcess: *mut c_void, dwPriorityClass: u32) -> i32;
    fn GetProcessTimes(
        hProcess: *mut c_void,
        lpCreationTime: *mut c_void,
        lpExitTime: *mut c_void,
        lpKernelTime: *mut c_void,
        lpUserTime: *mut c_void,
    ) -> i32;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn guid_roundtrip() {
        let s = guid_to_string(&GUID_HIGH_PERFORMANCE);
        assert_eq!(s, "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c");
        let parsed = parse_guid_string(&s).unwrap();
        assert_eq!(parsed, GUID_HIGH_PERFORMANCE);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn current_process_creation_time_exists() {
        let pid = std::process::id();
        assert!(get_process_creation_time(pid).is_some());
    }
}
