use gcc_game_mode::{SessionJournal, SessionState, JOURNAL_SCHEMA_VERSION};
use platform_windows::{get_process_creation_time, PowerSource, ProcessPriorityLevel};
use serde_json::Value;
use std::fs;
use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

fn test_appdata() -> std::path::PathBuf {
    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    std::env::temp_dir().join(format!(
        "gcc-cli-session-test-{}-{unique}",
        std::process::id()
    ))
}

fn journal(game_pid: u32, game_creation_time: Option<u64>) -> SessionJournal {
    SessionJournal {
        schema_version: JOURNAL_SCHEMA_VERSION,
        session_id: "test-session".into(),
        state: SessionState::Running,
        owner: "playnite".into(),
        owner_pid: std::process::id(),
        owner_creation_time: get_process_creation_time(std::process::id()),
        game_id: "playnite-test-game".into(),
        game_exe: "game.exe".into(),
        game_pid,
        game_creation_time,
        start_time_epoch_secs: 1,
        power_source: PowerSource::Ac,
        prior_power_scheme_guid: None,
        applied_power_scheme_guid: None,
        prior_priority_class: None,
        requested_priority: ProcessPriorityLevel::Normal,
        suspended_pids: vec![],
        operations: vec![],
    }
}

fn run_resume(appdata: &std::path::Path) -> (i32, Value) {
    let output = Command::new(env!("CARGO_BIN_EXE_gcc-gamemode"))
        .arg("resume")
        .env("LOCALAPPDATA", appdata)
        .output()
        .expect("start gcc-gamemode resume");
    let status_code = output.status.code().unwrap_or(-1);
    let response: Value = serde_json::from_slice(&output.stdout).unwrap_or_else(|_| {
        panic!(
            "CLI returned invalid JSON: {}",
            String::from_utf8_lossy(&output.stdout)
        )
    });
    assert_eq!(response["schema_version"], 3);
    (status_code, response)
}

#[cfg(target_os = "windows")]
fn run_start(appdata: &std::path::Path, game_pid: u32, owner_pid: u32) -> (i32, Value) {
    let output = Command::new(env!("CARGO_BIN_EXE_gcc-gamemode"))
        .args([
            "start",
            "--game-pid",
            &game_pid.to_string(),
            "--game-exe",
            "game.exe",
            "--owner",
            "playnite",
            "--owner-pid",
            &owner_pid.to_string(),
            "--no-power",
        ])
        .env("LOCALAPPDATA", appdata)
        .output()
        .expect("start gcc-gamemode start");
    let status_code = output.status.code().unwrap_or(-1);
    let response: Value = serde_json::from_slice(&output.stdout).unwrap_or_else(|_| {
        panic!(
            "CLI returned invalid JSON: {}",
            String::from_utf8_lossy(&output.stdout)
        )
    });
    assert_eq!(response["schema_version"], 3);
    (status_code, response)
}

#[cfg(target_os = "windows")]
#[test]
fn resume_preserves_a_live_game_and_legacy_lockfile() {
    let appdata = test_appdata();
    let gcc_dir = appdata.join("gaming-ocd");
    fs::create_dir_all(&gcc_dir).unwrap();

    let creation_time = get_process_creation_time(std::process::id()).unwrap();
    let session = journal(std::process::id(), Some(creation_time));
    fs::write(
        gcc_dir.join("session_journal.json"),
        serde_json::to_vec(&session).unwrap(),
    )
    .unwrap();
    fs::write(
        gcc_dir.join("suspended_session.lock"),
        r#"{"game_pid":1,"game_exe":"legacy.exe","suspended_pids":[],"timestamp_epoch_secs":1}"#,
    )
    .unwrap();

    let (code, response) = run_resume(&appdata);
    assert_eq!(code, 0);
    assert_eq!(response["status"], "active_preserved");
    assert!(gcc_dir.join("session_journal.json").exists());
    assert!(gcc_dir.join("suspended_session.lock").exists());

    fs::remove_dir_all(appdata).unwrap();
}

#[cfg(target_os = "windows")]
#[test]
fn resume_recovers_a_stale_journal() {
    let appdata = test_appdata();
    let gcc_dir = appdata.join("gaming-ocd");
    fs::create_dir_all(&gcc_dir).unwrap();
    fs::write(
        gcc_dir.join("session_journal.json"),
        serde_json::to_vec(&journal(u32::MAX, None)).unwrap(),
    )
    .unwrap();

    let (code, response) = run_resume(&appdata);
    assert_eq!(code, 0);
    assert_eq!(response["status"], "resumed");
    assert!(!gcc_dir.join("session_journal.json").exists());

    fs::remove_dir_all(appdata).unwrap();
}

#[cfg(target_os = "windows")]
#[test]
fn concurrent_starts_create_only_one_session() {
    let appdata = test_appdata();
    fs::create_dir_all(&appdata).unwrap();
    let game_pid = std::process::id();
    let owner_pid = std::process::id();
    let first_appdata = appdata.clone();
    let second_appdata = appdata.clone();

    let first = std::thread::spawn(move || run_start(&first_appdata, game_pid, owner_pid));
    let second = std::thread::spawn(move || run_start(&second_appdata, game_pid, owner_pid));
    let results = [first.join().unwrap(), second.join().unwrap()];

    assert_eq!(results.iter().filter(|(code, _)| *code == 0).count(), 1);
    assert_eq!(results.iter().filter(|(code, _)| *code == 3).count(), 1);
    assert!(appdata
        .join("gaming-ocd")
        .join("session_journal.json")
        .exists());

    fs::remove_dir_all(appdata).unwrap();
}
