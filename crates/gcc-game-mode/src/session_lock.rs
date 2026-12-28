use gcc_core::{GccError, Result};
use std::ffi::c_void;

/// Serializes session journal transitions across the Tauri process, Playnite
/// CLI invocations, and recovery watchers. The mutex is held only while a
/// journal transition is read or committed; the journal owns the longer-lived
/// session state.
pub struct SessionStartLock {
    #[cfg(target_os = "windows")]
    handle: *mut c_void,
}

impl SessionStartLock {
    pub fn acquire() -> Result<Self> {
        #[cfg(target_os = "windows")]
        unsafe {
            const WAIT_OBJECT_0: u32 = 0x00000000;
            const WAIT_ABANDONED: u32 = 0x00000080;
            const WAIT_TIMEOUT: u32 = 0x00000102;
            const INFINITE_TIMEOUT_MS: u32 = 15_000;
            let name: Vec<u16> = "Local\\GCC.GameMode.SessionTransition.v1\0"
                .encode_utf16()
                .collect();
            let handle = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
            if handle.is_null() {
                return Err(GccError::Platform(
                    "Could not create the Game Mode session mutex".into(),
                ));
            }

            let wait_result = WaitForSingleObject(handle, INFINITE_TIMEOUT_MS);
            if wait_result == WAIT_OBJECT_0 || wait_result == WAIT_ABANDONED {
                return Ok(Self { handle });
            }

            CloseHandle(handle);
            let detail = if wait_result == WAIT_TIMEOUT {
                "Timed out waiting for another Game Mode session transition".to_string()
            } else {
                format!("Could not acquire Game Mode session mutex (wait result {wait_result})")
            };
            return Err(GccError::Platform(detail));
        }

        #[cfg(not(target_os = "windows"))]
        {
            Ok(Self {})
        }
    }
}

#[cfg(target_os = "windows")]
impl Drop for SessionStartLock {
    fn drop(&mut self) {
        unsafe {
            ReleaseMutex(self.handle);
            CloseHandle(self.handle);
        }
    }
}

#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
extern "system" {
    fn CreateMutexW(
        lp_mutex_attributes: *const c_void,
        initial_owner: i32,
        name: *const u16,
    ) -> *mut c_void;
    fn WaitForSingleObject(handle: *mut c_void, milliseconds: u32) -> u32;
    fn ReleaseMutex(handle: *mut c_void) -> i32;
    fn CloseHandle(handle: *mut c_void) -> i32;
}
