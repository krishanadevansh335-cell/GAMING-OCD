use crate::whitelist::ProcessWhitelist;
use gcc_core::{GccError, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::ffi::c_void;
use std::fs;
use std::path::PathBuf;

type NtSuspendProcessFn = unsafe extern "system" fn(process_handle: *mut c_void) -> i32;
type NtResumeProcessFn = unsafe extern "system" fn(process_handle: *mut c_void) -> i32;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SuspendedSession {
    pub game_pid: u32,
    pub game_exe: String,
    pub suspended_pids: Vec<u32>,
    pub timestamp_epoch_secs: u64,
}

pub struct ProcessFreezer {
    whitelist: ProcessWhitelist,
    nt_suspend: Option<NtSuspendProcessFn>,
    nt_resume: Option<NtResumeProcessFn>,
}

impl ProcessFreezer {
    pub fn new() -> Self {
        let (nt_suspend, nt_resume) = Self::resolve_ntdll_symbols();
        Self {
            whitelist: ProcessWhitelist::default(),
            nt_suspend,
            nt_resume,
        }
    }

    fn resolve_ntdll_symbols() -> (Option<NtSuspendProcessFn>, Option<NtResumeProcessFn>) {
        #[cfg(target_os = "windows")]
        unsafe {
            use std::ffi::CString;
            let ntdll_name = CString::new("ntdll.dll").unwrap();
            let h_ntdll = windows_sys_load_library(&ntdll_name);
            if h_ntdll.is_null() {
                return (None, None);
            }

            let suspend_name = CString::new("NtSuspendProcess").unwrap();
            let resume_name = CString::new("NtResumeProcess").unwrap();

            let suspend_proc = windows_sys_get_proc(h_ntdll, &suspend_name);
            let resume_proc = windows_sys_get_proc(h_ntdll, &resume_name);

            let suspend_fn: Option<NtSuspendProcessFn> = if !suspend_proc.is_null() {
                Some(std::mem::transmute(suspend_proc))
            } else {
                None
            };

            let resume_fn: Option<NtResumeProcessFn> = if !resume_proc.is_null() {
                Some(std::mem::transmute(resume_proc))
            } else {
                None
            };

            (suspend_fn, resume_fn)
        }
        #[cfg(not(target_os = "windows"))]
        {
            (None, None)
        }
    }

    /// Primary entry point: Automatically snapshots non-essential background processes,
    /// reloads user `keep_running` config, protects the game process & sibling exes,
    /// and reversibly suspends non-whitelisted background processes.
    pub fn freeze_for_game(
        &mut self,
        game_pid: u32,
        game_exe: &str,
        extra_session_exes: &[String],
    ) -> Result<SuspendedSession> {
        // Re-initialize whitelist from defaults + latest %LOCALAPPDATA%\gaming-ocd\config.json
        self.whitelist = ProcessWhitelist::default();
        self.whitelist.add_session_whitelist(game_exe);
        for sibling in extra_session_exes {
            self.whitelist.add_session_whitelist(sibling);
        }

        let running_processes = self.enumerate_running_processes()?;
        let mut suspended = Vec::new();

        let current_pid = std::process::id();
        let mut protected_pids = HashSet::new();
        protected_pids.insert(0); // System Idle
        protected_pids.insert(4); // System
        protected_pids.insert(current_pid);
        protected_pids.insert(game_pid);

        for (pid, exe_name) in running_processes {
            if protected_pids.contains(&pid) {
                continue;
            }

            if self.whitelist.is_protected(&exe_name) {
                continue;
            }

            // Suspend this non-essential background process
            if self.suspend_pid(pid).is_ok() {
                suspended.push(pid);
            }
        }

        let session = SuspendedSession {
            game_pid,
            game_exe: game_exe.to_string(),
            suspended_pids: suspended,
            timestamp_epoch_secs: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs(),
        };

        // Persist session to disk so any unexpected exit can be cleanly recovered
        self.write_recovery_lockfile(&session)?;

        Ok(session)
    }

    /// Dry-run preview: returns `(would_suspend, protected_count)` without freezing anything.
    pub fn preview_for_game(
        &mut self,
        game_pid: Option<u32>,
        game_exe: &str,
    ) -> Result<(Vec<(u32, String)>, usize)> {
        self.whitelist = ProcessWhitelist::default();
        self.whitelist.add_session_whitelist(game_exe);

        let running = self.enumerate_running_processes()?;
        let current_pid = std::process::id();
        let mut protected_pids = HashSet::new();
        protected_pids.insert(0);
        protected_pids.insert(4);
        protected_pids.insert(current_pid);
        if let Some(pid) = game_pid {
            protected_pids.insert(pid);
        }

        let mut would_suspend = Vec::new();
        let mut protected_count = 0usize;

        for (pid, exe_name) in running {
            if protected_pids.contains(&pid) || self.whitelist.is_protected(&exe_name) {
                protected_count += 1;
            } else {
                would_suspend.push((pid, exe_name));
            }
        }

        Ok((would_suspend, protected_count))
    }

    /// Automatically resumes all suspended processes in reverse order
    pub fn resume_session(&self, session: &SuspendedSession) -> Result<()> {
        let mut failures = Vec::new();
        for &pid in session.suspended_pids.iter().rev() {
            if let Err(error) = self.resume_pid(pid) {
                failures.push(format!("PID {pid}: {error}"));
            }
        }
        if !failures.is_empty() {
            return Err(GccError::Platform(format!(
                "Could not resume every suspended process: {}",
                failures.join("; ")
            )));
        }
        self.remove_recovery_lockfile();
        Ok(())
    }

    pub fn suspend_pid(&self, pid: u32) -> Result<()> {
        #[cfg(target_os = "windows")]
        unsafe {
            if let Some(suspend_fn) = self.nt_suspend {
                let handle = open_process_for_suspend(pid);
                if !handle.is_null() {
                    let status = suspend_fn(handle);
                    close_handle(handle);
                    if status >= 0 {
                        return Ok(());
                    }
                }
            }
            Err(GccError::Platform(format!("Failed to suspend PID {}", pid)))
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = pid;
            Ok(())
        }
    }

    pub fn resume_pid(&self, pid: u32) -> Result<()> {
        #[cfg(target_os = "windows")]
        unsafe {
            if let Some(resume_fn) = self.nt_resume {
                let handle = open_process_for_suspend(pid);
                if !handle.is_null() {
                    let status = resume_fn(handle);
                    close_handle(handle);
                    if status >= 0 {
                        return Ok(());
                    }
                }
            }
            Err(GccError::Platform(format!("Failed to resume PID {}", pid)))
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = pid;
            Ok(())
        }
    }

    pub fn enumerate_running_processes(&self) -> Result<Vec<(u32, String)>> {
        #[cfg(target_os = "windows")]
        unsafe {
            enumerate_windows_processes()
        }
        #[cfg(not(target_os = "windows"))]
        {
            Ok(vec![])
        }
    }

    fn recovery_path() -> PathBuf {
        let mut path = dirs_or_local_appdata();
        path.push("gaming-ocd");
        path.push("suspended_session.lock");
        path
    }

    pub fn write_recovery_lockfile(&self, session: &SuspendedSession) -> Result<()> {
        let path = Self::recovery_path();
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let data = serde_json::to_string_pretty(session)?;
        fs::write(path, data)?;
        Ok(())
    }

    pub fn remove_recovery_lockfile(&self) {
        let path = Self::recovery_path();
        let _ = fs::remove_file(path);
    }

    /// Reads the current recovery lockfile without resuming it
    pub fn read_active_session() -> Result<Option<SuspendedSession>> {
        let path = Self::recovery_path();
        if path.exists() {
            let content = fs::read_to_string(&path)?;
            let session: SuspendedSession = serde_json::from_str(&content)?;
            return Ok(Some(session));
        }
        Ok(None)
    }

    /// Recovers any pending suspended processes from a previous crash/abrupt shutdown
    pub fn recover_previous_session() -> Result<Option<SuspendedSession>> {
        let path = Self::recovery_path();
        if path.exists() {
            let content = fs::read_to_string(&path)?;
            let session: SuspendedSession = serde_json::from_str(&content)?;
            let freezer = ProcessFreezer::new();
            freezer.resume_session(&session)?;
            return Ok(Some(session));
        }
        Ok(None)
    }
}

fn dirs_or_local_appdata() -> PathBuf {
    if let Ok(appdata) = std::env::var("LOCALAPPDATA") {
        PathBuf::from(appdata)
    } else {
        std::env::temp_dir()
    }
}

#[cfg(target_os = "windows")]
extern "system" {
    fn LoadLibraryA(lpLibFileName: *const u8) -> *mut c_void;
    fn GetProcAddress(hModule: *mut c_void, lpProcName: *const u8) -> *mut c_void;
    fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> *mut c_void;
    fn CloseHandle(hObject: *mut c_void) -> i32;
    fn CreateToolhelp32Snapshot(dwFlags: u32, th32ProcessID: u32) -> *mut c_void;
    fn Process32FirstW(hSnapshot: *mut c_void, lppe: *mut PROCESSENTRY32W) -> i32;
    fn Process32NextW(hSnapshot: *mut c_void, lppe: *mut PROCESSENTRY32W) -> i32;
}

#[cfg(target_os = "windows")]
const PROCESS_SUSPEND_RESUME: u32 = 0x0800;
#[cfg(target_os = "windows")]
const TH32CS_SNAPPROCESS: u32 = 0x00000002;

#[cfg(target_os = "windows")]
#[repr(C)]
struct PROCESSENTRY32W {
    dwSize: u32,
    cntUsage: u32,
    th32ProcessID: u32,
    th32DefaultHeapID: usize,
    th32ModuleID: u32,
    cntThreads: u32,
    th32ParentProcessID: u32,
    pcPriClassBase: i32,
    dwFlags: u32,
    szExeFile: [u16; 260],
}

#[cfg(target_os = "windows")]
unsafe fn windows_sys_load_library(name: &std::ffi::CStr) -> *mut c_void {
    LoadLibraryA(name.as_ptr() as *const u8)
}

#[cfg(target_os = "windows")]
unsafe fn windows_sys_get_proc(module: *mut c_void, name: &std::ffi::CStr) -> *mut c_void {
    GetProcAddress(module, name.as_ptr() as *const u8)
}

#[cfg(target_os = "windows")]
unsafe fn open_process_for_suspend(pid: u32) -> *mut c_void {
    OpenProcess(PROCESS_SUSPEND_RESUME, 0, pid)
}

#[cfg(target_os = "windows")]
unsafe fn close_handle(handle: *mut c_void) {
    let _ = CloseHandle(handle);
}

#[cfg(target_os = "windows")]
unsafe fn enumerate_windows_processes() -> Result<Vec<(u32, String)>> {
    let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if snapshot.is_null() || snapshot as isize == -1 {
        return Err(GccError::Platform(
            "Failed to create process snapshot".into(),
        ));
    }

    let mut entries = Vec::new();
    let mut pe: PROCESSENTRY32W = std::mem::zeroed();
    pe.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;

    if Process32FirstW(snapshot, &mut pe) != 0 {
        loop {
            let len = pe
                .szExeFile
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(pe.szExeFile.len());
            let exe_name = String::from_utf16_lossy(&pe.szExeFile[..len]);
            entries.push((pe.th32ProcessID, exe_name));

            if Process32NextW(snapshot, &mut pe) == 0 {
                break;
            }
        }
    }

    CloseHandle(snapshot);
    Ok(entries)
}
