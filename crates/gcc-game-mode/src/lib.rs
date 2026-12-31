pub mod journal;
mod session_lock;

use gcc_core::{GccError, Result};
pub use journal::{OperationRecord, SessionJournal, SessionState, JOURNAL_SCHEMA_VERSION};
pub use platform_windows::{
    detect_power_source, get_process_creation_time, restore_process_priority,
    set_active_power_scheme, GameModeConfig, PowerSource, ProcessFreezer, ProcessPriorityLevel,
    SuspendedSession,
};
use serde::{Deserialize, Serialize};
use session_lock::SessionStartLock;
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
    /// Optional long-lived process that owns the session lifecycle (for example Playnite).
    /// The CLI process itself is short-lived and must not be recorded as the session owner.
    pub owner_pid: Option<u32>,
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

pub enum SafeResumeOutcome {
    Session(RecoveryOutcome),
    Legacy(Option<SuspendedSession>),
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
        // A legacy suspended-process lock may still belong to a live unified
        // session. Only recover it when no unified journal exists. A current
        // journal is handled by recover_if_stale, which preserves live games.
        if matches!(Self::recover_if_stale(), Ok(RecoveryOutcome::Idle)) {
            if let Ok(_lock) = SessionStartLock::acquire() {
                if matches!(SessionJournal::read_existing(), Ok(None)) {
                    let _ = ProcessFreezer::recover_previous_session();
                }
            }
        }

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

    /// Read-only status check. Stale journals never count as an active mode.
    pub fn has_active_session() -> Result<bool> {
        let _lock = SessionStartLock::acquire()?;
        Ok(SessionJournal::read_existing()?.is_some_and(|journal| {
            journal.state == SessionState::Running && Self::is_journal_live(&journal)
        }))
    }

    /// End only the session owned by the caller, even if another session began meanwhile.
    pub fn stop_owned_session(session_id: &str) -> Result<()> {
        let _lock = SessionStartLock::acquire()?;
        if let Some(journal) = SessionJournal::read_existing()? {
            if journal.session_id == session_id {
                Self::execute_recovery(&journal)?;
            }
        }
        Ok(())
    }

    /// Cross-process conflict guard + canonical `IDLE -> PREPARING -> RUNNING` transition.
    pub fn start_unified_session(
        &mut self,
        opts: SessionStartOptions,
        spawn_watcher: bool,
    ) -> Result<ActiveGameModeSession> {
        let _session_lock = SessionStartLock::acquire()?;
        // 1. Check if an active non-stale session already owns the system
        if let Some(existing) = SessionJournal::read_existing()? {
            if Self::is_journal_live(&existing) {
                return Err(GccError::Platform(format!(
                    "Conflicting active session '{}' owned by {} (PID {})",
                    existing.session_id, existing.owner, existing.owner_pid
                )));
            }
            // Stale journal from an earlier crash: recover cleanly before starting new session
            Self::execute_recovery(&existing)?;
        }

        let owner_pid = opts.owner_pid.unwrap_or_else(std::process::id);
        let owner_creation_time = get_process_creation_time(owner_pid);
        if opts.owner_pid.is_some() && owner_creation_time.is_none() {
            return Err(GccError::Platform(format!(
                "Could not verify session owner process {}",
                owner_pid
            )));
        }
        let game_creation_time = get_process_creation_time(opts.game_pid);
        #[cfg(target_os = "windows")]
        if game_creation_time.is_none() {
            return Err(GccError::Platform(format!(
                "Could not verify game process {}",
                opts.game_pid
            )));
        }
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

        // System mutations remain disabled until recovery failure handling and
        // crash-window journaling are verified on Windows.
        if opts.switch_power_plan {
            journal.operations.push(OperationRecord {
                operation: "power_plan".into(),
                status: "disabled".into(),
                detail: "Automatic power-plan switching is disabled pending recovery safety work"
                    .into(),
            });
        }

        // Process priority changes use the same incomplete recovery path, so do
        // not apply them from an automatically started game session.
        if opts.priority != ProcessPriorityLevel::Normal {
            journal.operations.push(OperationRecord {
                operation: "process_priority".into(),
                status: "disabled".into(),
                detail:
                    "Automatic process-priority changes are disabled pending recovery safety work"
                        .into(),
            });
        }

        // 4. NVAPI DRS capability status (non-fatal best-effort)
        let drs = platform_windows::check_drs_session(&opts.game_exe);
        journal.operations.push(OperationRecord {
            operation: "nvapi_drs".into(),
            status: drs.status,
            detail: drs.detail,
        });

        // Broad process suspension stays disabled until journal-before-change and
        // process-identity recovery have been hardened and validated on Windows.
        let session = SuspendedSession {
            game_pid: opts.game_pid,
            game_exe: opts.game_exe.clone(),
            suspended_pids: vec![],
            timestamp_epoch_secs: now_secs,
        };
        journal.state = SessionState::Running;
        journal.operations.push(OperationRecord {
            operation: "process_suspend".into(),
            status: "disabled".into(),
            detail:
                "Automatic background process suspension is disabled pending recovery safety work"
                    .into(),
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
                owner_pid: None,
                priority: ProcessPriorityLevel::Normal,
                switch_power_plan: false,
                allow_power_switch_on_battery: false,
            },
            true,
        )
    }

    /// Stops and rolls back the active session unconditionally (used by `gcc-gamemode stop`).
    pub fn stop_active_session() -> Result<RecoveryOutcome> {
        let _session_lock = SessionStartLock::acquire()?;
        match SessionJournal::read_existing()? {
            Some(journal) => {
                let recovered = Self::execute_recovery(&journal)?;
                Ok(RecoveryOutcome::Recovered(recovered))
            }
            None => Ok(RecoveryOutcome::Idle),
        }
    }

    /// Recovers only after the game process recorded in the journal has exited or
    /// its PID has been reused. Safe to call unconditionally during Playnite startup,
    /// including when the short-lived CLI process that wrote the journal has exited.
    pub fn recover_if_stale() -> Result<RecoveryOutcome> {
        let _session_lock = SessionStartLock::acquire()?;
        Self::recover_if_stale_locked()
    }

    /// Runs stale-only unified recovery and, only when no unified journal
    /// exists, resumes the legacy lockfile while holding the same transition
    /// mutex. This closes the gap between checking for a journal and touching
    /// legacy state during Playnite startup.
    pub fn resume_safely() -> Result<SafeResumeOutcome> {
        let _session_lock = SessionStartLock::acquire()?;
        match Self::recover_if_stale_locked()? {
            RecoveryOutcome::Idle => Ok(SafeResumeOutcome::Legacy(
                ProcessFreezer::recover_previous_session()?,
            )),
            outcome => Ok(SafeResumeOutcome::Session(outcome)),
        }
    }

    fn recover_if_stale_locked() -> Result<RecoveryOutcome> {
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
        // A running game is the authoritative proof that the session is still
        // active. The manager (Playnite/Tauri) can have exited independently;
        // recovering then could interrupt the game while resuming its peers.
        is_pid_matching_creation(journal.game_pid, journal.game_creation_time)
    }

    fn execute_recovery(journal: &SessionJournal) -> Result<SessionJournal> {
        let mut recovering = journal.clone();
        recovering.state = SessionState::Recovering;
        recovering.write_atomic()?;

        // 1. Resume suspended background processes in reverse order
        let freezer = ProcessFreezer::new();
        let legacy_session = SuspendedSession {
            game_pid: journal.game_pid,
            game_exe: journal.game_exe.clone(),
            suspended_pids: journal.suspended_pids.clone(),
            timestamp_epoch_secs: journal.start_time_epoch_secs,
        };
        freezer.resume_session(&legacy_session)?;

        // 2. Restore prior power scheme ONLY if GCC actually changed it
        if let (Some(ref prior), Some(_applied)) = (
            &journal.prior_power_scheme_guid,
            &journal.applied_power_scheme_guid,
        ) {
            set_active_power_scheme(prior)?;
        }

        // 3. Restore prior game process priority if still running
        if let Some(prev_prio) = journal.prior_priority_class {
            if is_pid_matching_creation(journal.game_pid, journal.game_creation_time) {
                restore_process_priority(journal.game_pid, prev_prio)?;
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
        if matches!(Self::recover_if_stale(), Ok(RecoveryOutcome::Idle)) {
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
        _ => false,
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

        let query_succeeded = success != 0;
        let is_active = query_succeeded && exit_code == STILL_ACTIVE;
        if is_active {
            return true;
        }

        // OpenProcess can fail for access reasons. Toolhelp still reports the
        // PID, so preserve the session conservatively when the process exists
        // but its creation time cannot be queried.
        ProcessFreezer::new()
            .enumerate_running_processes()
            .map(|processes| processes.iter().any(|(process_id, _)| *process_id == pid))
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = pid;
        false
    }
}
