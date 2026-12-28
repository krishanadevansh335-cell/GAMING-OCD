use gcc_game_mode::{
    GameModeController, OperationRecord, ProcessPriorityLevel, RecoveryOutcome, SafeResumeOutcome,
    SessionJournal, SessionStartOptions, SessionState,
};
use platform_windows::{get_process_creation_time, GameModeConfig, ProcessFreezer};
use serde::Serialize;
use std::process::ExitCode;

const SCHEMA_VERSION: u32 = 3;
const EXIT_OK: u8 = 0;
const EXIT_INVALID_ARGS: u8 = 2;
const EXIT_RUNTIME_ERROR: u8 = 3;

#[derive(Serialize)]
struct ErrorResponse<'a> {
    schema_version: u32,
    status: &'static str,
    code: &'a str,
    message: &'a str,
}

#[derive(Serialize)]
struct SessionStartResponse {
    schema_version: u32,
    status: &'static str,
    session_id: String,
    state: SessionState,
    game_pid: u32,
    game_exe: String,
    suspended_pids: Vec<u32>,
    suspended_count: usize,
    operations: Vec<OperationRecord>,
}

#[derive(Serialize)]
struct StatusResponse {
    schema_version: u32,
    status: &'static str,
    session_id: Option<String>,
    state: SessionState,
    owner: Option<String>,
    game_pid: Option<u32>,
    game_exe: Option<String>,
    suspended_pids: Vec<u32>,
    suspended_count: usize,
}

#[derive(Serialize)]
struct DryRunProcess {
    pid: u32,
    exe: String,
}

#[derive(Serialize)]
struct DryRunResponse {
    schema_version: u32,
    status: &'static str,
    game_exe: String,
    would_suspend_count: usize,
    protected_count: usize,
    would_suspend: Vec<DryRunProcess>,
}

#[derive(Serialize)]
struct SuspendResponse {
    schema_version: u32,
    status: &'static str,
    game_pid: u32,
    game_exe: String,
    suspended_pids: Vec<u32>,
    suspended_count: usize,
}

#[derive(Serialize)]
struct ResumeResponse {
    schema_version: u32,
    status: &'static str,
    session_id: Option<String>,
    resumed_pids: Vec<u32>,
    resumed_count: usize,
}

#[derive(Serialize)]
struct ConfigResponse {
    schema_version: u32,
    status: &'static str,
    config_path: String,
    config: GameModeConfig,
}

fn emit_json<T: Serialize>(value: &T) {
    if let Ok(line) = serde_json::to_string(value) {
        println!("{}", line);
    }
}

fn fail(exit_code: u8, code: &str, message: &str) -> ExitCode {
    emit_json(&ErrorResponse {
        schema_version: SCHEMA_VERSION,
        status: "error",
        code,
        message,
    });
    ExitCode::from(exit_code)
}

fn parse_flag_value(args: &[String], flag: &str) -> Option<String> {
    args.windows(2)
        .find(|pair| pair[0] == flag)
        .map(|pair| pair[1].clone())
}

fn parse_priority(val: Option<String>) -> ProcessPriorityLevel {
    match val.as_deref().map(|s| s.to_lowercase()).as_deref() {
        Some("above_normal") | Some("abovenormal") => ProcessPriorityLevel::AboveNormal,
        Some("high") => ProcessPriorityLevel::High,
        _ => ProcessPriorityLevel::Normal,
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().collect();
    let Some(cmd) = args.get(1).map(|s| s.as_str()) else {
        return fail(
            EXIT_INVALID_ARGS,
            "MISSING_COMMAND",
            "Expected subcommand: start | stop | recover | status | dry-run | suspend | resume | config",
        );
    };

    match cmd {
        "start" => {
            let Some(pid_str) = parse_flag_value(&args, "--game-pid") else {
                return fail(
                    EXIT_INVALID_ARGS,
                    "MISSING_GAME_PID",
                    "Usage: gcc-gamemode start --game-pid <pid> --game-exe <name.exe> [--game-id <id>] [--owner <playnite|cli>] [--owner-pid <pid>] [--priority <normal|above_normal|high>]",
                );
            };
            let Ok(game_pid) = pid_str.parse::<u32>() else {
                return fail(EXIT_INVALID_ARGS, "INVALID_GAME_PID", "game-pid must be a valid u32");
            };
            let Some(game_exe) = parse_flag_value(&args, "--game-exe") else {
                return fail(
                    EXIT_INVALID_ARGS,
                    "MISSING_GAME_EXE",
                    "Usage: gcc-gamemode start --game-pid <pid> --game-exe <name.exe>",
                );
            };
            let game_id = parse_flag_value(&args, "--game-id").unwrap_or_else(|| game_exe.clone());
            let owner = parse_flag_value(&args, "--owner").unwrap_or_else(|| "cli".into());
            let owner_pid = match parse_flag_value(&args, "--owner-pid") {
                Some(value) => match value.parse::<u32>() {
                    Ok(pid) if pid > 0 && get_process_creation_time(pid).is_some() => Some(pid),
                    _ => {
                        return fail(
                            EXIT_INVALID_ARGS,
                            "INVALID_OWNER_PID",
                            "owner-pid must identify a running process",
                        )
                    }
                },
                None => None,
            };
            let priority = parse_priority(parse_flag_value(&args, "--priority"));
            let no_power = args.iter().any(|a| a == "--no-power");

            let mut controller = GameModeController::new();
            match controller.start_unified_session(
                SessionStartOptions {
                    game_id,
                    game_pid,
                    game_exe,
                    candidate_exes: vec![],
                    owner,
                    owner_pid,
                    priority,
                    switch_power_plan: !no_power,
                    allow_power_switch_on_battery: false,
                },
                false,
            ) {
                Ok(active) => {
                    let count = active.journal.suspended_pids.len();
                    emit_json(&SessionStartResponse {
                        schema_version: SCHEMA_VERSION,
                        status: "running",
                        session_id: active.journal.session_id,
                        state: active.journal.state,
                        game_pid: active.journal.game_pid,
                        game_exe: active.journal.game_exe,
                        suspended_pids: active.journal.suspended_pids,
                        suspended_count: count,
                        operations: active.journal.operations,
                    });
                    ExitCode::from(EXIT_OK)
                }
                Err(e) => fail(EXIT_RUNTIME_ERROR, "SESSION_START_FAILED", &e.to_string()),
            }
        }

        "stop" => match GameModeController::stop_active_session() {
            Ok(RecoveryOutcome::Recovered(journal)) => {
                let count = journal.suspended_pids.len();
                emit_json(&ResumeResponse {
                    schema_version: SCHEMA_VERSION,
                    status: "stopped",
                    session_id: Some(journal.session_id),
                    resumed_pids: journal.suspended_pids,
                    resumed_count: count,
                });
                ExitCode::from(EXIT_OK)
            }
            Ok(RecoveryOutcome::Idle) | Ok(RecoveryOutcome::ActiveSessionPreserved(_)) => {
                emit_json(&ResumeResponse {
                    schema_version: SCHEMA_VERSION,
                    status: "idle",
                    session_id: None,
                    resumed_pids: vec![],
                    resumed_count: 0,
                });
                ExitCode::from(EXIT_OK)
            }
            Err(e) => fail(EXIT_RUNTIME_ERROR, "SESSION_STOP_FAILED", &e.to_string()),
        },

        "recover" => match GameModeController::recover_if_stale() {
            Ok(RecoveryOutcome::Recovered(journal)) => {
                let count = journal.suspended_pids.len();
                emit_json(&ResumeResponse {
                    schema_version: SCHEMA_VERSION,
                    status: "recovered",
                    session_id: Some(journal.session_id),
                    resumed_pids: journal.suspended_pids,
                    resumed_count: count,
                });
                ExitCode::from(EXIT_OK)
            }
            Ok(RecoveryOutcome::ActiveSessionPreserved(journal)) => {
                let count = journal.suspended_pids.len();
                emit_json(&StatusResponse {
                    schema_version: SCHEMA_VERSION,
                    status: "active_preserved",
                    session_id: Some(journal.session_id),
                    state: journal.state,
                    owner: Some(journal.owner),
                    game_pid: Some(journal.game_pid),
                    game_exe: Some(journal.game_exe),
                    suspended_pids: journal.suspended_pids,
                    suspended_count: count,
                });
                ExitCode::from(EXIT_OK)
            }
            Ok(RecoveryOutcome::Idle) => {
                emit_json(&ResumeResponse {
                    schema_version: SCHEMA_VERSION,
                    status: "idle",
                    session_id: None,
                    resumed_pids: vec![],
                    resumed_count: 0,
                });
                ExitCode::from(EXIT_OK)
            }
            Err(e) => fail(EXIT_RUNTIME_ERROR, "RECOVERY_FAILED", &e.to_string()),
        },

        "status" => {
            if let Ok(Some(journal)) = SessionJournal::read_existing() {
                let count = journal.suspended_pids.len();
                emit_json(&StatusResponse {
                    schema_version: SCHEMA_VERSION,
                    status: "active",
                    session_id: Some(journal.session_id),
                    state: journal.state,
                    owner: Some(journal.owner),
                    game_pid: Some(journal.game_pid),
                    game_exe: Some(journal.game_exe),
                    suspended_pids: journal.suspended_pids,
                    suspended_count: count,
                });
                return ExitCode::from(EXIT_OK);
            }
            match ProcessFreezer::read_active_session() {
                Ok(Some(session)) => {
                    let count = session.suspended_pids.len();
                    emit_json(&StatusResponse {
                        schema_version: SCHEMA_VERSION,
                        status: "active",
                        session_id: None,
                        state: SessionState::Running,
                        owner: None,
                        game_pid: Some(session.game_pid),
                        game_exe: Some(session.game_exe),
                        suspended_pids: session.suspended_pids,
                        suspended_count: count,
                    });
                    ExitCode::from(EXIT_OK)
                }
                Ok(None) => {
                    emit_json(&StatusResponse {
                        schema_version: SCHEMA_VERSION,
                        status: "idle",
                        session_id: None,
                        state: SessionState::Idle,
                        owner: None,
                        game_pid: None,
                        game_exe: None,
                        suspended_pids: vec![],
                        suspended_count: 0,
                    });
                    ExitCode::from(EXIT_OK)
                }
                Err(e) => fail(EXIT_RUNTIME_ERROR, "STATUS_READ_FAILED", &e.to_string()),
            }
        }

        "dry-run" => {
            let game_exe = parse_flag_value(&args, "--game-exe").unwrap_or_default();
            if game_exe.is_empty() {
                return fail(
                    EXIT_INVALID_ARGS,
                    "MISSING_GAME_EXE",
                    "Usage: gcc-gamemode dry-run --game-exe <name.exe> [--game-pid <pid>]",
                );
            }
            let game_pid = parse_flag_value(&args, "--game-pid").and_then(|v| v.parse::<u32>().ok());
            let mut freezer = ProcessFreezer::new();
            match freezer.preview_for_game(game_pid, &game_exe) {
                Ok((list, protected_count)) => {
                    let would_suspend: Vec<DryRunProcess> = list
                        .into_iter()
                        .map(|(pid, exe)| DryRunProcess { pid, exe })
                        .collect();
                    let count = would_suspend.len();
                    emit_json(&DryRunResponse {
                        schema_version: SCHEMA_VERSION,
                        status: "dry_run",
                        game_exe,
                        would_suspend_count: count,
                        protected_count,
                        would_suspend,
                    });
                    ExitCode::from(EXIT_OK)
                }
                Err(e) => fail(EXIT_RUNTIME_ERROR, "DRY_RUN_FAILED", &e.to_string()),
            }
        }

        "suspend" => {
            let Some(pid_str) = parse_flag_value(&args, "--game-pid") else {
                return fail(
                    EXIT_INVALID_ARGS,
                    "MISSING_GAME_PID",
                    "Usage: gcc-gamemode suspend --game-pid <pid> --game-exe <name.exe>",
                );
            };
            let Ok(game_pid) = pid_str.parse::<u32>() else {
                return fail(EXIT_INVALID_ARGS, "INVALID_GAME_PID", "game-pid must be a valid u32");
            };
            let Some(game_exe) = parse_flag_value(&args, "--game-exe") else {
                return fail(
                    EXIT_INVALID_ARGS,
                    "MISSING_GAME_EXE",
                    "Usage: gcc-gamemode suspend --game-pid <pid> --game-exe <name.exe>",
                );
            };

            let mut freezer = ProcessFreezer::new();
            match freezer.freeze_for_game(game_pid, &game_exe, &[]) {
                Ok(session) => {
                    let count = session.suspended_pids.len();
                    emit_json(&SuspendResponse {
                        schema_version: SCHEMA_VERSION,
                        status: "suspended",
                        game_pid: session.game_pid,
                        game_exe: session.game_exe,
                        suspended_pids: session.suspended_pids,
                        suspended_count: count,
                    });
                    ExitCode::from(EXIT_OK)
                }
                Err(e) => fail(EXIT_RUNTIME_ERROR, "SUSPEND_FAILED", &e.to_string()),
            }
        }

        // Safe startup recovery: do not roll back a session whose game process
        // is still running. Use `stop` for an explicit unconditional stop.
        "resume" => match GameModeController::resume_safely() {
            Ok(SafeResumeOutcome::Session(RecoveryOutcome::Recovered(journal))) => {
                let count = journal.suspended_pids.len();
                emit_json(&ResumeResponse {
                    schema_version: SCHEMA_VERSION,
                    status: "resumed",
                    session_id: Some(journal.session_id),
                    resumed_pids: journal.suspended_pids,
                    resumed_count: count,
                });
                ExitCode::from(EXIT_OK)
            }
            Ok(SafeResumeOutcome::Session(RecoveryOutcome::ActiveSessionPreserved(journal))) => {
                let suspended_count = journal.suspended_pids.len();
                emit_json(&StatusResponse {
                    schema_version: SCHEMA_VERSION,
                    status: "active_preserved",
                    session_id: Some(journal.session_id),
                    state: journal.state,
                    owner: Some(journal.owner),
                    game_pid: Some(journal.game_pid),
                    game_exe: Some(journal.game_exe),
                    suspended_pids: journal.suspended_pids,
                    suspended_count,
                });
                ExitCode::from(EXIT_OK)
            }
            Ok(SafeResumeOutcome::Session(RecoveryOutcome::Idle))
            | Ok(SafeResumeOutcome::Legacy(None)) => {
                emit_json(&ResumeResponse {
                    schema_version: SCHEMA_VERSION,
                    status: "idle",
                    session_id: None,
                    resumed_pids: vec![],
                    resumed_count: 0,
                });
                ExitCode::from(EXIT_OK)
            }
            Ok(SafeResumeOutcome::Legacy(Some(session))) => {
                let count = session.suspended_pids.len();
                emit_json(&ResumeResponse {
                    schema_version: SCHEMA_VERSION,
                    status: "resumed",
                    session_id: None,
                    resumed_pids: session.suspended_pids,
                    resumed_count: count,
                });
                ExitCode::from(EXIT_OK)
            }
            Err(e) => fail(EXIT_RUNTIME_ERROR, "RESUME_FAILED", &e.to_string()),
        },

        "config" => match GameModeConfig::load_or_create() {
            Ok(config) => {
                emit_json(&ConfigResponse {
                    schema_version: SCHEMA_VERSION,
                    status: "ok",
                    config_path: GameModeConfig::config_path().to_string_lossy().into_owned(),
                    config,
                });
                ExitCode::from(EXIT_OK)
            }
            Err(e) => fail(EXIT_RUNTIME_ERROR, "CONFIG_FAILED", &e.to_string()),
        },

        other => fail(
            EXIT_INVALID_ARGS,
            "UNKNOWN_COMMAND",
            &format!(
                "Unknown subcommand '{}'. Expected: start | stop | recover | status | dry-run | suspend | resume | config",
                other
            ),
        ),
    }
}
