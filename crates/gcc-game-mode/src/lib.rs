use gcc_core::Result;
use platform_windows::{ProcessFreezer, SuspendedSession};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PerformanceProfile {
    Eco,
    Balanced,
    Performance,
    Turbo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveGameModeSession {
    pub session: SuspendedSession,
    pub is_active: bool,
}

pub struct GameModeController {
    pub active_profile: PerformanceProfile,
    freezer: ProcessFreezer,
}

impl Default for GameModeController {
    fn default() -> Self {
        Self::new()
    }
}

impl GameModeController {
    pub fn new() -> Self {
        // Auto-recover any orphaned session from an earlier crash immediately on startup
        let _ = ProcessFreezer::recover_previous_session();

        Self {
            active_profile: PerformanceProfile::Performance,
            freezer: ProcessFreezer::new(),
        }
    }

    /// Automatically freeze non-essential background processes for target game
    /// and spawn a background thread monitoring the game's PID.
    /// The instant the game terminates or crashes, all processes are automatically resumed.
    pub fn start_game_session(
        &mut self,
        game_pid: u32,
        game_exe: &str,
    ) -> Result<ActiveGameModeSession> {
        let session = self.freezer.freeze_for_game(game_pid, game_exe)?;
        let session_clone = session.clone();

        let stop_flag = Arc::new(AtomicBool::new(false));
        let flag_clone = Arc::clone(&stop_flag);

        // Spawn zero-latency watcher thread to monitor game PID
        thread::Builder::new()
            .name(format!("pid-watcher-{}", game_pid))
            .spawn(move || {
                Self::watch_pid_until_exit(game_pid, session_clone, flag_clone);
            })
            .map_err(|e| gcc_core::GccError::Platform(e.to_string()))?;

        Ok(ActiveGameModeSession {
            session,
            is_active: true,
        })
    }

    /// Polling/event watcher checking for process termination
    fn watch_pid_until_exit(
        game_pid: u32,
        session: SuspendedSession,
        _stop_flag: Arc<AtomicBool>,
    ) {
        #[cfg(target_os = "windows")]
        unsafe {
            use std::ffi::c_void;
            extern "system" {
                fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> *mut c_void;
                fn WaitForSingleObject(hHandle: *mut c_void, dwMilliseconds: u32) -> u32;
                fn CloseHandle(hObject: *mut c_void) -> i32;
            }

            const SYNCHRONIZE: u32 = 0x00100000;
            const INFINITE: u32 = 0xFFFFFFFF;

            let handle = OpenProcess(SYNCHRONIZE, 0, game_pid);
            if !handle.is_null() {
                // Blocks until game process exits or crashes with zero CPU overhead
                let _ = WaitForSingleObject(handle, INFINITE);
                CloseHandle(handle);
            } else {
                // Fallback polling if handle cannot be opened with SYNCHRONIZE
                while is_pid_alive(game_pid) {
                    thread::sleep(Duration::from_millis(500));
                }
            }
        }

        #[cfg(not(target_os = "windows"))]
        {
            while is_pid_alive(game_pid) {
                thread::sleep(Duration::from_millis(500));
            }
        }

        // The instant game exits: auto-resume everything!
        let freezer = ProcessFreezer::new();
        let _ = freezer.resume_session(&session);
    }

    /// Manual emergency thaw if needed
    pub fn emergency_resume(&self, session: &SuspendedSession) -> Result<()> {
        self.freezer.resume_session(session)
    }
}

fn is_pid_alive(pid: u32) -> bool {
    #[cfg(target_os = "windows")]
    unsafe {
        use std::ffi::c_void;
        extern "system" {
            fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> *mut c_void;
            fn GetExitCodeProcess(hProcess: *mut c_void, lpExitCode: *mut u32) -> i32;
            fn CloseHandle(hObject: *mut c_void) -> i32;
        }

        const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
        const STILL_ACTIVE: u32 = 259;

        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return false;
        }

        let mut exit_code: u32 = 0;
        let success = GetExitCodeProcess(handle, &mut exit_code);
        CloseHandle(handle);

        success != 0 && exit_code == STILL_ACTIVE
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = pid;
        false
    }
}
