use gcc_core::Result;
pub use platform_windows::GameModeConfig;
use platform_windows::{ProcessFreezer, SuspendedSession};
use serde::{Deserialize, Serialize};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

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

    pub fn get_config(&self) -> Result<GameModeConfig> {
        GameModeConfig::load_or_create()
    }

    pub fn update_config(&self, config: &GameModeConfig) -> Result<()> {
        config.save()
    }

    /// Waits up to `timeout` for any executable in `candidate_exes` to appear in the
    /// active Windows process list (used when launching via `steam://rungameid/...`).
    pub fn wait_for_game_process(
        &self,
        candidate_exes: &[String],
        timeout: Duration,
    ) -> Option<(u32, String)> {
        if candidate_exes.is_empty() {
            return None;
        }
        let start = Instant::now();
        while start.elapsed() < timeout {
            if let Some(found) = self.find_running_candidate(candidate_exes) {
                return Some(found);
            }
            thread::sleep(Duration::from_millis(500));
        }
        None
    }

    fn find_running_candidate(&self, candidate_exes: &[String]) -> Option<(u32, String)> {
        let running = self.freezer.enumerate_running_processes().ok()?;
        for (pid, exe_name) in running {
            if candidate_exes
                .iter()
                .any(|cand| cand.eq_ignore_ascii_case(&exe_name))
            {
                return Some((pid, exe_name));
            }
        }
        None
    }

    /// Automatically freezes non-essential background processes (respecting `keep_running`
    /// in config.json + protected OS/GPU/Audio/AC processes), protects the game exe and
    /// any sibling exes in `candidate_exes`, and spawns a handoff-aware PID watcher.
    pub fn start_game_session(
        &mut self,
        game_pid: u32,
        game_exe: &str,
        candidate_exes: Vec<String>,
    ) -> Result<ActiveGameModeSession> {
        let session = self
            .freezer
            .freeze_for_game(game_pid, game_exe, &candidate_exes)?;
        let session_clone = session.clone();

        let mut all_candidates = candidate_exes;
        if !all_candidates
            .iter()
            .any(|c| c.eq_ignore_ascii_case(game_exe))
        {
            all_candidates.push(game_exe.to_string());
        }

        let stop_flag = Arc::new(AtomicBool::new(false));
        let flag_clone = Arc::clone(&stop_flag);

        thread::Builder::new()
            .name(format!("pid-watcher-{}", game_pid))
            .spawn(move || {
                Self::watch_pid_with_handoff(game_pid, all_candidates, session_clone, flag_clone);
            })
            .map_err(|e| gcc_core::GccError::Platform(e.to_string()))?;

        Ok(ActiveGameModeSession {
            session,
            is_active: true,
        })
    }

    /// Watches `current_pid` using zero-overhead `WaitForSingleObject`.
    /// When a PID exits (e.g. a launcher/anticheat bootstrapper handing off to the
    /// actual game binary), checks for 2 seconds whether any sibling exe in
    /// `candidate_exes` is alive and transfers the watch to it before resuming.
    fn watch_pid_with_handoff(
        initial_pid: u32,
        candidate_exes: Vec<String>,
        session: SuspendedSession,
        _stop_flag: Arc<AtomicBool>,
    ) {
        let freezer = ProcessFreezer::new();
        let mut current_pid = initial_pid;

        loop {
            wait_for_single_pid(current_pid);

            // Brief grace window for launcher/anti-cheat -> game binary handoff
            thread::sleep(Duration::from_secs(2));

            let mut next_pid = None;
            if let Ok(running) = freezer.enumerate_running_processes() {
                for (pid, exe_name) in running {
                    if pid != current_pid
                        && candidate_exes
                            .iter()
                            .any(|c| c.eq_ignore_ascii_case(&exe_name))
                    {
                        next_pid = Some(pid);
                        break;
                    }
                }
            }

            if let Some(pid) = next_pid {
                current_pid = pid;
            } else {
                break;
            }
        }

        // Game and any child/handoff binaries have exited: auto-resume everything
        let _ = freezer.resume_session(&session);
    }

    pub fn emergency_resume(&self, session: &SuspendedSession) -> Result<()> {
        self.freezer.resume_session(session)
    }
}

fn wait_for_single_pid(pid: u32) {
    #[cfg(target_os = "windows")]
    unsafe {
        use std::ffi::c_void;
        extern "system" {
            fn OpenProcess(
                dwDesiredAccess: u32,
                bInheritHandle: i32,
                dwProcessId: u32,
            ) -> *mut c_void;
            fn WaitForSingleObject(hHandle: *mut c_void, dwMilliseconds: u32) -> u32;
            fn CloseHandle(hObject: *mut c_void) -> i32;
        }

        const SYNCHRONIZE: u32 = 0x00100000;
        const INFINITE: u32 = 0xFFFFFFFF;

        let handle = OpenProcess(SYNCHRONIZE, 0, pid);
        if !handle.is_null() {
            let _ = WaitForSingleObject(handle, INFINITE);
            CloseHandle(handle);
        } else {
            while is_pid_alive(pid) {
                thread::sleep(Duration::from_millis(500));
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        while is_pid_alive(pid) {
            thread::sleep(Duration::from_millis(500));
        }
    }
}

fn is_pid_alive(pid: u32) -> bool {
    #[cfg(target_os = "windows")]
    unsafe {
        use std::ffi::c_void;
        extern "system" {
            fn OpenProcess(
                dwDesiredAccess: u32,
                bInheritHandle: i32,
                dwProcessId: u32,
            ) -> *mut c_void;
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
