use gcc_core::{GccError, Result};

/// Mandatory integrity label RID used by a normal interactive Windows process.
pub const MEDIUM_INTEGRITY_RID: u32 = 0x2000;

/// Returns the current process token's mandatory integrity label RID.
///
/// This is a read-only token query. It is used to avoid starting Steam under a
/// low-integrity sandbox token, which cannot write to the user's normal Steam
/// registry state even when the user's account has write access.
#[cfg(target_os = "windows")]
pub fn current_process_integrity_rid() -> Result<u32> {
    unsafe {
        let mut token = std::ptr::null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return Err(GccError::Platform(format!(
                "Could not inspect the current Windows process token: {}",
                std::io::Error::last_os_error()
            )));
        }
        let result = token_integrity_rid(token);
        CloseHandle(token);
        result
    }
}

#[cfg(target_os = "windows")]
unsafe fn token_integrity_rid(token: *mut std::ffi::c_void) -> Result<u32> {
    let mut required = 0;
    let _ = GetTokenInformation(
        token,
        TOKEN_INTEGRITY_LEVEL,
        std::ptr::null_mut(),
        0,
        &mut required,
    );
    if required == 0 {
        return Err(GccError::Platform(format!(
            "Could not read the Windows token integrity level: {}",
            std::io::Error::last_os_error()
        )));
    }

    let mut buffer = vec![0u8; required as usize];
    if GetTokenInformation(
        token,
        TOKEN_INTEGRITY_LEVEL,
        buffer.as_mut_ptr() as *mut std::ffi::c_void,
        required,
        &mut required,
    ) == 0
    {
        return Err(GccError::Platform(format!(
            "Could not read the Windows token integrity level: {}",
            std::io::Error::last_os_error()
        )));
    }

    let label = std::ptr::read_unaligned(buffer.as_ptr() as *const SidAndAttributes);
    if label.sid.is_null() {
        return Err(GccError::Platform(
            "The Windows token did not contain an integrity SID.".into(),
        ));
    }
    let count = GetSidSubAuthorityCount(label.sid);
    if count.is_null() || *count == 0 {
        return Err(GccError::Platform(
            "The Windows token contained an invalid integrity SID.".into(),
        ));
    }
    let rid = GetSidSubAuthority(label.sid, (*count - 1) as u32);
    if rid.is_null() {
        return Err(GccError::Platform(
            "The Windows token did not contain an integrity RID.".into(),
        ));
    }
    Ok(std::ptr::read_unaligned(rid))
}

#[cfg(not(target_os = "windows"))]
pub fn current_process_integrity_rid() -> Result<u32> {
    Ok(MEDIUM_INTEGRITY_RID)
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct SidAndAttributes {
    sid: *mut std::ffi::c_void,
    attributes: u32,
}

#[cfg(target_os = "windows")]
const TOKEN_QUERY: u32 = 0x0008;
#[cfg(target_os = "windows")]
const TOKEN_INTEGRITY_LEVEL: i32 = 25;
#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetCurrentProcess() -> *mut std::ffi::c_void;
    fn CloseHandle(handle: *mut std::ffi::c_void) -> i32;
}

#[cfg(target_os = "windows")]
#[link(name = "advapi32")]
unsafe extern "system" {
    fn OpenProcessToken(
        process_handle: *mut std::ffi::c_void,
        desired_access: u32,
        token_handle: *mut *mut std::ffi::c_void,
    ) -> i32;
    fn GetTokenInformation(
        token_handle: *mut std::ffi::c_void,
        token_information_class: i32,
        token_information: *mut std::ffi::c_void,
        token_information_length: u32,
        return_length: *mut u32,
    ) -> i32;
    fn GetSidSubAuthorityCount(sid: *mut std::ffi::c_void) -> *mut u8;
    fn GetSidSubAuthority(sid: *mut std::ffi::c_void, index: u32) -> *mut u32;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn medium_integrity_threshold_matches_windows_mandatory_label_rids() {
        assert_eq!(MEDIUM_INTEGRITY_RID, 0x2000);
        assert!(0x1000 < MEDIUM_INTEGRITY_RID);
        assert!(0x2000 >= MEDIUM_INTEGRITY_RID);
        assert!(0x3000 >= MEDIUM_INTEGRITY_RID);
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn current_process_integrity_can_be_read() {
        assert!(current_process_integrity_rid().is_ok());
    }
}
