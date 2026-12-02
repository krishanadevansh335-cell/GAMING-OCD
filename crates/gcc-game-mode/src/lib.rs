pub mod journal;

use gcc_core::{GccError, Result};
pub use journal::{OperationRecord, SessionJournal, SessionState, JOURNAL_SCHEMA_VERSION};
pub use platform_windows::{
    detect_power_source, get_active_power_scheme, get_process_creation_time, guid_to_string,
    restore_process_priority, set_active_power_scheme, set_process_priority, GameModeConfig,
    PowerSource, ProcessFreezer, ProcessPriorityLevel, SuspendedSession, GUID_HIGH_PERFORMANCE,
};
use serde::{Deserialize, Serialize};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PerformanceProfile {
    Eco,
    Balanced,
    Performance,
    Turbo,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionStartOptions {
    pub game_id: String,
    pub game_pid: u32,
    pub game_exe: String,
    pub candidate_exes: Vec<String>,
    pub owner: String,
    pub priority: ProcessPriorityLevel,
    pub switch_power_plan: bool,
    pub allow_power_switch_on_battery: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveGameModeSession {
    pub session: SuspendedSession,
    pub journal: SessionJournal,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum RecoveryOutcome {
    Idle,
    Recovered(SessionJournal),
    ActiveSessionPreserved(SessionJournal),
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
        let _ = Self::recover_if_stale();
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

    /// Cross-process conflict guard + canonical `IDLE -> PREPARING -> RUNNING` transition.
    pub fn start_unified_session(
        &mut self,
        opts: SessionStartOptions,
        spawn_watcher: bool,
    ) -> Result<ActiveGameModeSession> {
        // 1. Check if an active non-stale session already owns the system
        if let Some(existing) = SessionJournal::read_existing().unwrap_or(None) {
            if Self::is_journal_live(&existing) {
                return Err(GccError::Platform(format!(
                    "Conflicting active session '{}' owned by {} (PID {})",
                    existing.session_id, existing.owner, existing.owner_pid
                )));
            }
            // Stale journal from an earlier crash: recover cleanly before starting new session
            let _ = Self::execute_recovery(&existing);
        }

        let owner_pid = std::process::id();
        let owner_creation_time = get_process_creation_time(owner_pid);
        let game_creation_time = get_process_creation_time(opts.game_pid);
        let now_secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let session_id = format!("gcc-{}-{}", opts.game_pid, now_secs);
        let power_source = detect_power_source();

        let mut journal = SessionJournal {
            schema_version: JOURNAL_SCHEMA_VERSION,
            session_id,
            state: SessionState::Preparing,
            owner: opts.owner.clone(),
            owner_pid,
            owner_creation_time,
            game_id: opts.game_id.clone(),
            game_exe: opts.game_exe.clone(),
            game_pid: opts.game_pid,
            game_creation_time,
            start_time_epoch_secs: now_secs,
            power_source,
            prior_power_scheme_guid: None,
            applied_power_scheme_guid: None,
            prior_priority_class: None,
            requested_priority: opts.priority,
            suspended_pids: vec![],
            operations: vec![],
        };
        journal.write_atomic()?;

        // 2. Laptop-safe Power Plan transition (only on AC unless explicitly overridden)
        if opts.switch_power_plan {
            if power_source == PowerSource::Battery && !opts.allow_power_switch_on_battery {
                journal.operations.push(OperationRecord {
                    operation: "power_plan".into(),
                    status: "skipped".into(),
                    detail: "On battery power; preserving normal power plan".into(),
                });
            } else {
                match get_active_power_scheme() {
                    Ok(prior_guid) => {
                        let target_guid = guid_to_string(&GUID_HIGH_PERFORMANCE);
                        if prior_guid.eq_ignore_ascii_case(&target_guid) {
                            journal.operations.push(OperationRecord {
                                operation: "power_plan".into(),
                                status: "skipped".into(),
                                detail: "High Performance plan already active".into(),
                            });
                        } else {
                            journal.prior_power_scheme_guid = Some(prior_guid);
                            match set_active_power_scheme(&target_guid) {
                                Ok(()) => {
                                    journal.applied_power_scheme_guid = Some(target_guid.clone());
                                    journal.operations.push(OperationRecord {
                                        operation: "power_plan".into(),
                                        status: "applied".into(),
                                        detail: format!("Switched to {}", target_guid),
                                    });
                                }
                                Err(e) => {
                                    journal.operations.push(OperationRecord {
                                        operation: "power_plan".into(),
                                        status: "failed".into(),
                                        detail: e.to_string(),
                                    });
                                }
                            }
                        }
                    }
                    Err(e) => {
                        journal.operations.push(OperationRecord {
                            operation: "power_plan".into(),
                            status: "unsupported".into(),
                            detail: e.to_string(),
                        });
                    }
                }
            }
        }

        // 3. Process Priority (defaults to Normal; AboveNormal/High only if requested)
        if opts.priority != ProcessPriorityLevel::Normal {
            match set_process_priority(opts.game_pid, opts.priority) {
                Ok(prev) => {
                    journal.prior_priority_class = Some(prev);
                    journal.operations.push(OperationRecord {
                        operation: "process_priority".into(),
                        status: "applied".into(),
                        detail: format!("Set priority to {:?}", opts.priority),
                    });
                }
                Err(e) => {
                    journal.operations.push(OperationRecord {
                        operation: "process_priority".into(),
                        status: "failed".into(),
                        detail: e.to_string(),
                    });
                }
            }
        }

        // 4. NVAPI DRS capability status (non-fatal best-effort placeholder until NVAPI crate wired)
        journal.operations.push(OperationRecord {
            operation: "nvapi_drs".into(),
            status: "unsupported".into(),
            detail: "NVAPI DRS adapter not yet linked; skipping safely".into(),
        });

        // 5. Freeze non-whitelisted background processes
        let session = self
            .freezer
            .freeze_for_game(opts.game_pid, &opts.game_exe, &opts.candidate_exes)?;
        journal.suspended_pids = session.suspended_pids.clone();
        journal.state = SessionState::Running;
        journal.operations.push(OperationRecord {
            operation: "process_suspend".into(),
            status: "applied".into(),
            detail: format!("Suspended {} background processes", journal.suspended_pids.len()),
        });
        journal.write_atomic()?;

        if spawn_watcher {
            let mut all_candidates = opts.candidate_exes;
            if !all_candidates
                .iter()
                .any(|c| c.eq_ignore_ascii_case(&opts.game_exe))
            {
                all_candidates.push(opts.game_exe);
            }
            let session_clone = session.clone();
            let stop_flag = Arc::new(AtomicBool::new(false));
            let flag_clone = Arc::clone(&stop_flag);
            thread::Builder::new()
                .name(format!("pid-watcher-{}", opts.game_pid))
                .spawn(move || {
                    Self::watch_pid_with_handoff(
                        opts.game_pid,
                        all_candidates,
                        session_clone,
                        flag_clone,
                    );
                })
                .map_err(|e| GccError::Platform(e.to_string()))?;
        }

        Ok(ActiveGameModeSession {
            session,
            journal,
            is_active: true,
        })
    }

    /// Backwards-compatible wrapper used by `LauncherService`
    pub fn start_game_session(
        &mut self,
        game_pid: u32,
        game_exe: &str,
        candidate_exes: Vec<String>,
    ) -> Result<ActiveGameModeSession> {
        self.start_unified_session(
            SessionStartOptions {
                game_id: game_exe.to_string(),
                game_pid,
                game_exe: game_exe.to_string(),
                candidate_exes,
                owner: "tauri".into(),
                priority: ProcessPriorityLevel::Normal,
                switch_power_plan: true,
                allow_power_switch_on_battery: false,
            },
            true,
        )
    }

    /// Stops and rolls back the active session unconditionally (used by `gcc-gamemode stop` / `resume`).
    pub fn stop_active_session() -> Result<RecoveryOutcome> {
        match SessionJournal::read_existing()? {
            Some(journal) => {
                let recovered = Self::execute_recovery(&journal)?;
                Ok(RecoveryOutcome::Recovered(recovered))
            }
            None => Ok(RecoveryOutcome::Idle),
        }
    }

    /// Recovers ONLY if the journal is genuinely stale (neither game PID nor owner PID is alive
    /// with its recorded creation timestamp). Safe to call unconditionally on Playnite startup!
    pub fn recover_if_stale() -> Result<RecoveryOutcome> {
        let Some(journal) = SessionJournal::read_existing()? else {
            return Ok(RecoveryOutcome::Idle);
        };
        if Self::is_journal_live(&journal) {
            return Ok(RecoveryOutcome::ActiveSessionPreserved(journal));
        }
        let recovered = Self::execute_recovery(&journal)?;
        Ok(RecoveryOutcome::Recovered(recovered))
    }

    fn is_journal_live(journal: &SessionJournal) -> bool {
        let game_live = is_pid_matching_creation(journal.game_pid, journal.game_creation_time);
        let owner_live = is_pid_matching_creation(journal.owner_pid, journal.owner_creation_time);
        game_live && owner_live
    }

    fn execute_recovery(journal: &SessionJournal) -> Result<SessionJournal> {
        let mut recovering = journal.clone();
        recovering.state = SessionState::Recovering;
        let _ = recovering.write_atomic();

        // 1. Resume suspended background processes in reverse order
        let freezer = ProcessFreezer::new();
        let legacy_session = SuspendedSession {
            game_pid: journal.game_pid,
            game_exe: journal.game_exe.clone(),
            suspended_pids: journal.suspended_pids.clone(),
            timestamp_epoch_secs: journal.start_time_epoch_secs,
        };
        let _ = freezer.resume_session(&legacy_session);

        // 2. Restore prior power scheme ONLY if GCC actually changed it
        if let (Some(ref prior), Some(_applied)) = (
            &journal.prior_power_scheme_guid,
            &journal.applied_power_scheme_guid,
        ) {
            let _ = set_active_power_scheme(prior);
        }

        // 3. Restore prior game process priority if still running
        if let Some(prev_prio) = journal.prior_priority_class {
            if is_pid_matching_creation(journal.game_pid, journal.game_creation_time) {
                let _ = restore_process_priority(journal.game_pid, prev_prio);
            }
        }

        SessionJournal::remove();
        recovering.state = SessionState::Idle;
        Ok(recovering)
    }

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

        // Game exited: execute full transactional recovery (process resume + power plan restore)
        if let Ok(Some(journal)) = SessionJournal::read_existing() {
            let _ = Self::execute_recovery(&journal);
        } else {
            let _ = freezer.resume_session(&session);
        }
    }

    pub fn emergency_resume(&self, session: &SuspendedSession) -> Result<()> {
        self.freezer.resume_session(session)
    }
}

fn is_pid_matching_creation(pid: u32, expected_creation: Option<u64>) -> bool {
    if !is_pid_alive(pid) {
        return false;
    }
    match (expected_creation, get_process_creation_time(pid)) {
        (Some(exp), Some(actual)) => exp == actual,
        _ => true,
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
