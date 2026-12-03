use serde::{Deserialize, Serialize};
use std::ffi::c_void;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NvapiCapability {
    pub available: bool,
    pub drs_supported: bool,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrsProfileSnapshot {
    pub app_exe: String,
    pub prior_pstate: Option<u32>,
    pub applied: bool,
    pub status: String,
    pub detail: String,
}

/// Dynamically probes `nvapi64.dll` via `nvapi_QueryInterface` without static SDK linking.
/// Safe on non-NVIDIA systems and never blocks game launches.
pub fn probe_nvapi() -> NvapiCapability {
    #[cfg(target_os = "windows")]
    unsafe {
        use std::ffi::CString;
        extern "system" {
            fn LoadLibraryA(lpLibFileName: *const u8) -> *mut c_void;
            fn GetProcAddress(hModule: *mut c_void, lpProcName: *const u8) -> *mut c_void;
            fn FreeLibrary(hLibModule: *mut c_void) -> i32;
        }

        let dll = CString::new("nvapi64.dll").unwrap();
        let module = LoadLibraryA(dll.as_ptr() as *const u8);
        if module.is_null() {
            return NvapiCapability {
                available: false,
                drs_supported: false,
                detail: "nvapi64.dll not found".into(),
            };
        }

        let qi_name = CString::new("nvapi_QueryInterface").unwrap();
        let qi_ptr = GetProcAddress(module, qi_name.as_ptr() as *const u8);
        if qi_ptr.is_null() {
            FreeLibrary(module);
            return NvapiCapability {
                available: false,
                drs_supported: false,
                detail: "nvapi_QueryInterface export missing".into(),
            };
        }

        type QueryInterfaceFn = unsafe extern "C" fn(u32) -> *mut c_void;
        type InitFn = unsafe extern "C" fn() -> i32;
        type UnloadFn = unsafe extern "C" fn() -> i32;

        let query: QueryInterfaceFn = std::mem::transmute(qi_ptr);
        const NVAPI_INITIALIZE_ID: u32 = 0x0150_E828;
        const NVAPI_UNLOAD_ID: u32 = 0xD22B_DD7E;
        const NVAPI_DRS_CREATE_SESSION_ID: u32 = 0x0694_D52E;

        let init_ptr = query(NVAPI_INITIALIZE_ID);
        if init_ptr.is_null() {
            FreeLibrary(module);
            return NvapiCapability {
                available: false,
                drs_supported: false,
                detail: "NvAPI_Initialize symbol unavailable".into(),
            };
        }

        let init_fn: InitFn = std::mem::transmute(init_ptr);
        let init_status = init_fn();
        let drs_available = !query(NVAPI_DRS_CREATE_SESSION_ID).is_null();

        let unload_ptr = query(NVAPI_UNLOAD_ID);
        if !unload_ptr.is_null() {
            let unload_fn: UnloadFn = std::mem::transmute(unload_ptr);
            let _ = unload_fn();
        }
        FreeLibrary(module);

        if init_status == 0 {
            NvapiCapability {
                available: true,
                drs_supported: drs_available,
                detail: "NVAPI initialized successfully".into(),
            }
        } else {
            NvapiCapability {
                available: false,
                drs_supported: false,
                detail: format!("NvAPI_Initialize returned status {}", init_status),
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        NvapiCapability {
            available: false,
            drs_supported: false,
            detail: "Not running on Windows".into(),
        }
    }
}

/// Best-effort NVAPI DRS capability check for `PREFERRED_PSTATE`.
/// Reports `unsupported` cleanly if DRS profile mutation is not enabled.
pub fn check_drs_session(app_exe: &str) -> DrsProfileSnapshot {
    let cap = probe_nvapi();
    if !cap.available || !cap.drs_supported {
        return DrsProfileSnapshot {
            app_exe: app_exe.to_string(),
            prior_pstate: None,
            applied: false,
            status: "unsupported".into(),
            detail: cap.detail,
        };
    }

    DrsProfileSnapshot {
        app_exe: app_exe.to_string(),
        prior_pstate: None,
        applied: false,
        status: "unsupported".into(),
        detail: "NVAPI DRS detected; per-app PREFERRED_PSTATE mutation deferred until driver profile table is bound".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn probe_nvapi_does_not_panic() {
        let cap = probe_nvapi();
        assert!(!cap.detail.is_empty());
    }
}
