use gcc_core::{GameSessionRecord, GameSessionStatus, LaunchOutcome, ProcessIdentity};
use std::time::Duration;
use tauri::Emitter;

#[derive(Debug, PartialEq, Eq)]
enum Identity {
    Alive(String),
    Gone,
    Unknown,
}

/// A PID can be reused while a store-launched game is being monitored.
pub(super) fn matches_recorded_process(pid: u32, expected: &str) -> Option<bool> {
    match identity(pid) {
        Identity::Alive(actual) => Some(actual == expected),
        Identity::Gone => Some(false),
        Identity::Unknown => None,
    }
}

#[cfg(target_os = "windows")]
fn identity(pid: u32) -> Identity {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, GetLastError, WAIT_OBJECT_0},
        System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION},
    };
    unsafe {
        // SYNCHRONIZE permits a nonblocking check for a terminated process.
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION | 0x0010_0000, 0, pid);
        if handle.is_null() {
            return if GetLastError() == 87 {
                Identity::Gone
            } else {
                Identity::Unknown
            };
        }
        let terminated = WaitForSingleObject(handle, 0) == WAIT_OBJECT_0;
        CloseHandle(handle);
        if terminated {
            return Identity::Gone;
        }
    }
    platform_windows::get_process_creation_time(pid)
        .map(|time| Identity::Alive(format!("windows:{time}")))
        .unwrap_or(Identity::Unknown)
}

#[cfg(target_os = "linux")]
fn identity(pid: u32) -> Identity {
    let stat = match std::fs::read_to_string(format!("/proc/{pid}/stat")) {
        Ok(stat) => stat,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Identity::Gone,
        Err(_) => return Identity::Unknown,
    };
    let Some((_, fields)) = stat.rsplit_once(") ") else {
        return Identity::Unknown;
    };
    let fields: Vec<_> = fields.split_whitespace().collect();
    if fields.first() == Some(&"Z") {
        return Identity::Gone;
    }
    let Some(start) = fields.get(19) else {
        return Identity::Unknown;
    };
    let Ok(boot) = std::fs::read_to_string("/proc/sys/kernel/random/boot_id") else {
        return Identity::Unknown;
    };
    Identity::Alive(format!("linux:{}:{start}", boot.trim()))
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn identity(_: u32) -> Identity {
    Identity::Unknown
}

pub(super) fn record_identity(session: &mut GameSessionRecord) {
    let owner = std::process::id();
    if let (Identity::Alive(owner_id), Some(pid)) = (identity(owner), session.process_pid) {
        if let Identity::Alive(game_id) = identity(pid) {
            session.details["tracking_owner_pid"] = owner.into();
            session.details["tracking_owner_identity"] = owner_id.into();
            session.details["tracking_process_identity"] = game_id.into();
        }
    }
}

fn owner_is_gone(state: Identity, expected: &str) -> bool {
    match state {
        Identity::Gone => true,
        Identity::Alive(actual) => actual != expected,
        Identity::Unknown => false,
    }
}

pub fn recover(app: tauri::AppHandle) {
    // A second instance must never steal an active session from its owner.
    let Ok(database) = super::games::database_for_app(&app) else {
        return;
    };
    let Ok(sessions) = database.get_sessions(None) else {
        return;
    };
    for mut session in sessions
        .into_iter()
        .filter(|s| s.status == GameSessionStatus::Running)
    {
        let Some(owner) = session.details["tracking_owner_pid"]
            .as_u64()
            .and_then(|v| u32::try_from(v).ok())
        else {
            continue;
        };
        let Some(owner_id) = session.details["tracking_owner_identity"].as_str() else {
            continue;
        };
        let Some(game_id) = session.details["tracking_process_identity"]
            .as_str()
            .map(str::to_owned)
        else {
            continue;
        };
        let Some(pid) = session.process_pid else {
            continue;
        };
        if !owner_is_gone(identity(owner), owner_id) {
            continue;
        }
        let Identity::Alive(new_owner) = identity(std::process::id()) else {
            continue;
        };
        let previous = session.details.clone();
        record_owner(&mut session, &new_owner);
        if !matches!(
            database.claim_running_session(&session, &previous),
            Ok(true)
        ) {
            continue;
        }
        let app = app.clone();
        let failure_app = app.clone();
        let mut failed_session = session.clone();
        let worker = std::thread::Builder::new()
            .name(format!("gcc-recover-{pid}"))
            .spawn(move || {
                let initially_alive = identity(pid) == Identity::Alive(game_id.clone());
                if initially_alive {
                    while identity(pid) == Identity::Alive(game_id.clone()) {
                        std::thread::sleep(Duration::from_secs(1));
                    }
                }
                let final_state = identity(pid);
                let verified_exit = initially_alive && owner_is_gone(final_state, &game_id);
                session.status = if verified_exit {
                    GameSessionStatus::Exited
                } else {
                    GameSessionStatus::Failed
                };
                session.ended_at = Some(gcc_database::timestamp_now());
                // If the game had already stopped, its actual exit time is unknown.
                if verified_exit {
                    let now = gcc_database::timestamp_now()
                        .parse::<u64>()
                        .unwrap_or_default();
                    let start = session.started_at.parse::<u64>().unwrap_or(now);
                    session.playtime_seconds = now.saturating_sub(start);
                }
                session.details["recovery"] = if verified_exit {
                    "tracked_after_restart"
                } else {
                    "interrupted_exit_time_unknown"
                }
                .into();
                if let Ok(database) = super::games::database_for_app(&app) {
                    let _ = database.insert_session(&session);
                    if verified_exit {
                        let title = database
                            .get_all_games()
                            .ok()
                            .and_then(|games| games.into_iter().find(|g| g.id == session.game_id))
                            .map(|g| g.title)
                            .unwrap_or_else(|| session.game_id.to_string());
                        let _ = app.emit(
                            "game-launch-lifecycle",
                            LaunchOutcome::Exited {
                                game_id: session.game_id.clone(),
                                game_title: title,
                                process: ProcessIdentity {
                                    pid,
                                    launch_token: session.id,
                                },
                                exit_code: None,
                                playtime_seconds: session.playtime_seconds,
                                tracking_error: None,
                            },
                        );
                        super::games::backup_after_verified_exit(
                            app.clone(),
                            session.game_id.clone(),
                        );
                    }
                }
            });
        if let Err(error) = worker {
            failed_session.status = GameSessionStatus::Failed;
            failed_session.ended_at = Some(gcc_database::timestamp_now());
            failed_session.details["recovery"] =
                format!("Could not start recovery monitor: {error}").into();
            if let Ok(database) = super::games::database_for_app(&failure_app) {
                let _ = database.insert_session(&failed_session);
            }
        }
    }
}

fn record_owner(session: &mut GameSessionRecord, owner: &str) {
    session.details["tracking_owner_pid"] = std::process::id().into();
    session.details["tracking_owner_identity"] = owner.into();
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_confirmed_dead_or_reused_owners_can_be_claimed() {
        assert!(!owner_is_gone(Identity::Unknown, "old"));
        assert!(!owner_is_gone(Identity::Alive("old".into()), "old"));
        assert!(owner_is_gone(Identity::Alive("new".into()), "old"));
        assert!(owner_is_gone(Identity::Gone, "old"));
    }
    #[test]
    fn current_process_has_stable_identity() {
        let pid = std::process::id();
        let first = identity(pid);
        #[cfg(any(target_os = "windows", target_os = "linux"))]
        assert!(matches!(first, Identity::Alive(_)));
        assert_eq!(first, identity(pid));
    }

    #[test]
    fn recovery_test_child() {
        if std::env::var_os("GCC_RECOVERY_TEST_CHILD").is_some() {
            std::thread::sleep(Duration::from_secs(30));
        }
    }

    #[cfg(any(target_os = "windows", target_os = "linux"))]
    #[test]
    fn terminated_child_is_not_treated_as_a_live_game() {
        let mut child = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "commands::session_recovery::tests::recovery_test_child",
            ])
            .env("GCC_RECOVERY_TEST_CHILD", "1")
            .spawn()
            .unwrap();
        let state = identity(child.id());
        let expected = match &state {
            Identity::Alive(value) => Some(value.clone()),
            _ => None,
        };
        if let Some(expected) = &expected {
            assert_eq!(matches_recorded_process(child.id(), expected), Some(true));
            assert_eq!(
                matches_recorded_process(child.id(), "different-process"),
                Some(false)
            );
        }
        let _ = child.kill();
        let _ = child.wait();
        assert!(matches!(state, Identity::Alive(_)));
        assert_eq!(identity(child.id()), Identity::Gone);
        if let Some(expected) = expected {
            assert_eq!(matches_recorded_process(child.id(), &expected), Some(false));
        }
    }
}
