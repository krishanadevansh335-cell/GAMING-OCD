use gcc_core::{
    GameEntry, GameId, GameSessionRecord, GameSessionStatus, LaunchOutcome, LaunchRequest,
    LibraryScanResult, ProcessIdentity, ProviderId,
};
use gcc_database::LocalDatabase;
use gcc_game_mode::{
    GameModeConfig, GameModeController, ProcessPriorityLevel, SessionStartOptions,
};
use gcc_launcher::{
    candidate_process_ids, is_candidate_process_running, wait_for_new_candidate_process,
    LaunchExecution, LauncherService,
};
use gcc_library::{
    discover_game_executables, provider_capabilities, scan_installed_games_with_itch_roots,
    ManualProvider,
};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{Emitter, Manager};

static LAUNCHER: Mutex<Option<LauncherService>> = Mutex::new(None);

fn scan_library(database: &LocalDatabase) -> Result<LibraryScanResult, String> {
    let root = database
        .string_preference("itch.install_root")
        .map_err(|e| e.to_string())?;
    let roots = root
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .into_iter()
        .collect();
    Ok(scan_installed_games_with_itch_roots(roots))
}

#[tauri::command]
pub fn get_itch_install_root(app: tauri::AppHandle) -> Result<String, String> {
    Ok(database_for_app(&app)?
        .string_preference("itch.install_root")
        .map_err(|e| e.to_string())?
        .unwrap_or_default())
}

#[tauri::command]
pub fn set_itch_install_root(app: tauri::AppHandle, path: String) -> Result<(), String> {
    let path = path.trim();
    if !path.is_empty()
        && (!std::path::Path::new(path).is_absolute() || !std::path::Path::new(path).is_dir())
    {
        return Err(
            "Choose an existing absolute install folder, or clear the path to use the default."
                .into(),
        );
    }
    database_for_app(&app)?
        .set_string_preference("itch.install_root", path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_game_collections(
    app: tauri::AppHandle,
) -> Result<Vec<gcc_database::GameCollection>, String> {
    database_for_app(&app)?
        .list_collections()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_game_collection(
    app: tauri::AppHandle,
    id: Option<i64>,
    name: String,
    game_ids: Vec<String>,
) -> Result<i64, String> {
    database_for_app(&app)?
        .save_collection(id, &name, &game_ids)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_game_collection(app: tauri::AppHandle, id: i64) -> Result<(), String> {
    database_for_app(&app)?
        .delete_collection(id)
        .map_err(|e| e.to_string())
}

// Only called after a process exit has been verified. Backup failures do not
// change the game session outcome or delay its lifecycle event.
pub(super) fn backup_after_verified_exit(app: tauri::AppHandle, game_id: GameId) {
    let failure_app = app.clone();
    if let Err(error) = std::thread::Builder::new()
        .name("gcc-save-auto-backup".into())
        .spawn(
            move || match super::saves::auto_backup_on_game_exit(game_id.to_string()) {
                Ok(Some(_)) => {
                    let _ = app.emit(
                        "save-auto-backup-result",
                        serde_json::json!({"game_id": game_id, "ok": true}),
                    );
                }
                Ok(None) => {}
                Err(error) => {
                    let _ = app.emit(
                        "save-auto-backup-result",
                        serde_json::json!({"game_id": game_id, "ok": false, "error": error}),
                    );
                }
            },
        )
    {
        let _ = failure_app.emit("save-auto-backup-result", serde_json::json!({"ok": false, "error": format!("Could not start backup worker: {error}")}));
    }
}

// Game Mode currently records a safe session without changing system settings.
// Its journal is released on every normal watcher exit.
struct GameModeLease(Option<String>);

impl GameModeLease {
    fn start(game_id: &str, pid: u32, executable: &str) -> Self {
        let mut controller = GameModeController::new();
        let options = SessionStartOptions {
            game_id: game_id.to_owned(),
            game_pid: pid,
            game_exe: executable.to_owned(),
            candidate_exes: vec![],
            owner: "tauri".into(),
            owner_pid: Some(std::process::id()),
            priority: ProcessPriorityLevel::Normal,
            switch_power_plan: false,
            allow_power_switch_on_battery: false,
        };
        match controller.start_unified_session(options, false) {
            Ok(session) => Self(Some(session.journal.session_id)),
            Err(error) => {
                eprintln!("GCC could not start safe Game Mode: {error}");
                Self(None)
            }
        }
    }
}

impl Drop for GameModeLease {
    fn drop(&mut self) {
        if let Some(id) = &self.0 {
            if let Err(error) = GameModeController::stop_owned_session(id) {
                eprintln!("GCC could not close Game Mode: {error}");
            }
        }
    }
}

const STORE_HANDOFF_VERIFY_TIMEOUT: Duration = Duration::from_secs(120);
const STORE_HANDOFF_POLL_INTERVAL: Duration = Duration::from_secs(1);

fn persist_unverified_store_handoff(
    app: &tauri::AppHandle,
    session: &mut GameSessionRecord,
    reason: String,
) -> Option<String> {
    session.status = GameSessionStatus::ClientHandoff;
    session.ended_at = Some(gcc_database::timestamp_now());
    session.process_pid = None;
    session.details = serde_json::json!({
        "verification": "unverified",
        "reason": reason,
    });
    match database_for_app(app).and_then(|database| {
        database
            .insert_session(session)
            .map_err(|error| error.to_string())
    }) {
        Ok(()) => None,
        Err(error) => Some(format!("Could not persist unverified handoff: {error}")),
    }
}

fn verify_store_handoff(
    app: tauri::AppHandle,
    mut session: GameSessionRecord,
    game_id: GameId,
    game_title: String,
    provider: ProviderId,
    candidates: Vec<String>,
    preexisting_pids: Vec<u32>,
) {
    let (pid, executable_name) = match wait_for_new_candidate_process(
        &candidates,
        &preexisting_pids,
        STORE_HANDOFF_VERIFY_TIMEOUT,
        STORE_HANDOFF_POLL_INTERVAL,
    ) {
        Ok(Some(process)) => process,
        Ok(None) => {
            let reason = format!(
                "No game process matched the installed executable candidates within {} seconds.",
                STORE_HANDOFF_VERIFY_TIMEOUT.as_secs()
            );
            if let Some(error) = persist_unverified_store_handoff(&app, &mut session, reason) {
                eprintln!("GCC {error}");
            }
            let _ = app.emit(
                "game-launch-lifecycle",
                LaunchOutcome::ClientHandoff {
                    game_id,
                    game_title,
                    provider,
                },
            );
            return;
        }
        Err(error) => {
            if let Some(persist_error) = persist_unverified_store_handoff(
                &app,
                &mut session,
                format!("Could not verify the launched process: {error}"),
            ) {
                eprintln!("GCC {persist_error}");
            }
            let _ = app.emit(
                "game-launch-lifecycle",
                LaunchOutcome::ClientHandoff {
                    game_id,
                    game_title,
                    provider,
                },
            );
            return;
        }
    };

    let process = ProcessIdentity {
        pid,
        launch_token: session.id,
    };
    let process_started_at = Instant::now();
    session.status = GameSessionStatus::Running;
    session.started_at = gcc_database::timestamp_now();
    session.ended_at = None;
    session.playtime_seconds = 0;
    session.process_pid = Some(pid);
    session.details = serde_json::json!({
        "verification": "process_observed",
        "executable": executable_name,
    });
    super::session_recovery::record_identity(&mut session);
    let process_identity = session.details["tracking_process_identity"]
        .as_str()
        .map(str::to_owned);
    let mut tracking_error = database_for_app(&app)
        .and_then(|database| {
            database
                .insert_session(&session)
                .map_err(|error| error.to_string())
        })
        .err();
    if let Some(error) = &tracking_error {
        session.details["tracking_error"] = serde_json::Value::String(error.clone());
        let _ = database_for_app(&app).and_then(|database| {
            database
                .insert_session(&session)
                .map_err(|error| error.to_string())
        });
    }
    let _ = app.emit(
        "game-launch-lifecycle",
        LaunchOutcome::Running {
            game_id: game_id.clone(),
            game_title: game_title.clone(),
            process: process.clone(),
            session_id: session.id,
            tracking_error: tracking_error.clone(),
        },
    );

    let _game_mode = GameModeLease::start(&game_id.to_string(), pid, &executable_name);
    super::frames::start_for_session(app.clone(), pid, session.id);
    loop {
        std::thread::sleep(STORE_HANDOFF_POLL_INTERVAL);
        let still_same_process = is_candidate_process_running(pid, &candidates).map(|running| {
            running
                && process_identity.as_deref().is_none_or(|expected| {
                    super::session_recovery::matches_recorded_process(pid, expected).unwrap_or(true)
                })
        });
        match still_same_process {
            Ok(true) => {}
            Ok(false) => {
                session.status = GameSessionStatus::Exited;
                session.ended_at = Some(gcc_database::timestamp_now());
                session.playtime_seconds = process_started_at.elapsed().as_secs();
                session.details = serde_json::json!({
                    "verification": "process_observed",
                    "executable": executable_name,
                });
                tracking_error = database_for_app(&app)
                    .and_then(|database| {
                        database
                            .insert_session(&session)
                            .map_err(|error| error.to_string())
                    })
                    .err();
                if let Some(error) = &tracking_error {
                    session.details["tracking_error"] = serde_json::Value::String(error.clone());
                }
                backup_after_verified_exit(app.clone(), game_id.clone());
                let _ = app.emit(
                    "game-launch-lifecycle",
                    LaunchOutcome::Exited {
                        game_id,
                        game_title,
                        process,
                        exit_code: None,
                        playtime_seconds: session.playtime_seconds,
                        tracking_error,
                    },
                );
                return;
            }
            Err(error) => {
                let warning = format!("Could not continue monitoring the handed-off game: {error}");
                session.details["tracking_error"] = serde_json::Value::String(warning.clone());
                if let Err(persist_error) = database_for_app(&app).and_then(|database| {
                    database
                        .insert_session(&session)
                        .map_err(|error| error.to_string())
                }) {
                    eprintln!("GCC could not persist process monitoring warning: {persist_error}");
                }
                let _ = app.emit(
                    "game-launch-lifecycle",
                    LaunchOutcome::Running {
                        game_id,
                        game_title,
                        process,
                        session_id: session.id,
                        tracking_error: Some(warning),
                    },
                );
                return;
            }
        }
    }
}

enum HeroicInstallation {
    Executable(PathBuf),
    #[cfg(target_os = "linux")]
    Flatpak,
}

#[cfg(target_os = "windows")]
fn find_heroic() -> Option<HeroicInstallation> {
    let mut directories = Vec::new();
    for variable in ["LOCALAPPDATA", "ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(root) = std::env::var_os(variable) {
            let root = PathBuf::from(root);
            directories.push(root.join("Programs/Heroic"));
            directories.push(root.join("Heroic"));
        }
    }
    if let Some(paths) = std::env::var_os("PATH") {
        directories.extend(std::env::split_paths(&paths));
    }
    directories
        .into_iter()
        .map(|dir| dir.join("Heroic.exe"))
        .find(|path| path.is_file())
        .map(HeroicInstallation::Executable)
}

#[cfg(target_os = "windows")]
fn find_epic_launcher() -> Option<PathBuf> {
    let mut roots = Vec::new();
    for variable in ["ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"] {
        if let Some(root) = std::env::var_os(variable) {
            roots.push(PathBuf::from(root));
        }
    }
    roots
        .into_iter()
        .map(|root| root.join("Epic Games/Launcher/Portal/Binaries/Win64/EpicGamesLauncher.exe"))
        .find(|path| path.is_file())
}

#[cfg(target_os = "linux")]
fn find_heroic() -> Option<HeroicInstallation> {
    if let Some(paths) = std::env::var_os("PATH") {
        if let Some(path) = std::env::split_paths(&paths)
            .map(|dir| dir.join("heroic"))
            .find(|path| path.is_file())
        {
            return Some(HeroicInstallation::Executable(path));
        }
    }
    if std::process::Command::new("flatpak")
        .args(["info", "com.heroicgameslauncher.hgl"])
        .output()
        .is_ok_and(|output| output.status.success())
    {
        return Some(HeroicInstallation::Flatpak);
    }
    None
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn find_heroic() -> Option<HeroicInstallation> {
    None
}

#[derive(Clone, Serialize)]
pub struct HeroicStatus {
    available: bool,
    installation: Option<String>,
}

#[tauri::command]
pub fn get_heroic_status() -> HeroicStatus {
    let installation = find_heroic().map(|found| match found {
        HeroicInstallation::Executable(path) => path.display().to_string(),
        #[cfg(target_os = "linux")]
        HeroicInstallation::Flatpak => "Heroic Games Launcher (Flatpak)".to_owned(),
    });
    HeroicStatus {
        available: installation.is_some(),
        installation,
    }
}

#[tauri::command]
pub fn open_heroic_launcher() -> Result<(), String> {
    match find_heroic().ok_or("Heroic Games Launcher was not found.")? {
        HeroicInstallation::Executable(path) => {
            std::process::Command::new(&path)
                .spawn()
                .map_err(|error| format!("Could not open Heroic: {error}"))?;
        }
        #[cfg(target_os = "linux")]
        HeroicInstallation::Flatpak => {
            std::process::Command::new("flatpak")
                .args(["run", "com.heroicgameslauncher.hgl"])
                .spawn()
                .map_err(|error| format!("Could not open Heroic Flatpak: {error}"))?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn open_epic_launcher() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let path = find_epic_launcher()
            .ok_or("Epic Games Launcher was not found in its standard install locations.")?;
        std::process::Command::new(&path)
            .spawn()
            .map_err(|error| format!("Could not open Epic Games Launcher: {error}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("Epic Games Launcher friend handoff is only available on Windows. Use Heroic on Linux and share the room code or QR.".into())
    }
}

pub(crate) fn database_for_app(app: &tauri::AppHandle) -> Result<LocalDatabase, String> {
    let local_directory = app
        .path()
        .app_local_data_dir()
        .map_err(|error| format!("Could not locate GAMING-OCD local data directory: {error}"))?;
    let database_path = local_directory.join("gaming-ocd.sqlite3");

    // Preserve databases created by earlier builds that used the roaming app-data path.
    if !database_path.exists() {
        let legacy_path = app
            .path()
            .app_data_dir()
            .map_err(|error| format!("Could not locate legacy GAMING-OCD data directory: {error}"))?
            .join("gaming-ocd.sqlite3");
        if legacy_path.is_file() {
            std::fs::create_dir_all(&local_directory).map_err(|error| {
                format!(
                    "Could not create GAMING-OCD local data directory {}: {error}",
                    local_directory.display()
                )
            })?;
            std::fs::copy(&legacy_path, &database_path).map_err(|error| {
                format!(
                    "Could not migrate the existing game database from {} to {}: {error}",
                    legacy_path.display(),
                    database_path.display()
                )
            })?;
            for suffix in ["-wal", "-shm"] {
                let legacy_sidecar =
                    std::path::PathBuf::from(format!("{}{suffix}", legacy_path.display()));
                if legacy_sidecar.is_file() {
                    let destination =
                        std::path::PathBuf::from(format!("{}{suffix}", database_path.display()));
                    std::fs::copy(&legacy_sidecar, &destination).map_err(|error| {
                        format!(
                            "Could not migrate SQLite sidecar {}: {error}",
                            legacy_sidecar.display()
                        )
                    })?;
                }
            }
        }
    }

    std::fs::create_dir_all(&local_directory).map_err(|error| {
        format!(
            "Could not create GAMING-OCD local data directory {}: {error}",
            local_directory.display()
        )
    })?;
    LocalDatabase::open(&database_path).map_err(|error| error.to_string())
}

#[tauri::command]
pub fn list_games(app: tauri::AppHandle) -> Result<LibraryScanResult, String> {
    let database = database_for_app(&app)?;
    let hidden: std::collections::HashSet<_> = database
        .hidden_game_ids()
        .map_err(|e| e.to_string())?
        .into_iter()
        .collect();
    let games = database
        .get_all_games()
        .map_err(|error| format!("Could not read the saved game library: {error}"))?
        .into_iter()
        .filter(|game| !hidden.contains(&game.id.to_string()))
        .collect();
    let scanned_providers = database
        .get_scanned_providers()
        .map_err(|error| format!("Could not read provider scan state: {error}"))?;
    let provider_errors = database
        .get_provider_scan_errors()
        .map_err(|error| format!("Could not read provider scan errors: {error}"))?;
    Ok(LibraryScanResult {
        games,
        provider_capabilities: provider_capabilities(),
        scanned_providers,
        provider_errors,
    })
}

#[tauri::command]
pub fn list_hidden_games(app: tauri::AppHandle) -> Result<Vec<GameEntry>, String> {
    let db = database_for_app(&app)?;
    let hidden: std::collections::HashSet<_> = db
        .hidden_game_ids()
        .map_err(|e| e.to_string())?
        .into_iter()
        .collect();
    Ok(db
        .get_all_games()
        .map_err(|e| e.to_string())?
        .into_iter()
        .filter(|game| hidden.contains(&game.id.to_string()))
        .collect())
}

#[tauri::command]
pub fn set_game_hidden(app: tauri::AppHandle, id: GameId, hidden: bool) -> Result<(), String> {
    database_for_app(&app)?
        .set_game_hidden(&id, hidden)
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct MetadataRefreshResult {
    updated: usize,
    artwork_updated: usize,
    unavailable: usize,
    error: Option<String>,
}

#[tauri::command]
pub async fn refresh_steam_metadata(
    app: tauri::AppHandle,
) -> Result<MetadataRefreshResult, String> {
    use std::sync::atomic::{AtomicBool, Ordering};
    static RUNNING: AtomicBool = AtomicBool::new(false);
    struct RefreshGuard;
    impl Drop for RefreshGuard {
        fn drop(&mut self) {
            RUNNING.store(false, Ordering::Release);
        }
    }
    if RUNNING.swap(true, Ordering::AcqRel) {
        return Err("Steam metadata refresh is already running.".into());
    }
    let _guard = RefreshGuard;
    let games = database_for_app(&app)?
        .get_all_games()
        .map_err(|e| e.to_string())?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let mut result = MetadataRefreshResult {
        updated: 0,
        artwork_updated: 0,
        unavailable: 0,
        error: None,
    };
    // Refresh artwork from local launcher caches without changing installation or launch state.
    let (local_art, local_errors) = tokio::task::spawn_blocking(|| {
        use gcc_library::{EpicScanner, GameProvider, HeroicScanner};
        let mut entries = Vec::new();
        let mut errors = Vec::new();
        for provider in [
            &EpicScanner as &dyn GameProvider,
            &HeroicScanner as &dyn GameProvider,
        ] {
            for scan in [provider.discover_installed(), provider.discover_owned()] {
                match scan {
                    Ok(games) => entries.extend(games),
                    Err(error) => errors.push(error.to_string()),
                }
            }
        }
        (entries, errors)
    })
    .await
    .map_err(|e| e.to_string())?;
    for entry in local_art {
        if let Some(game) = games
            .iter()
            .find(|g| g.provider_game_id == entry.provider_game_id)
        {
            let incoming = &entry.metadata;
            if (game.metadata.cover_art.is_none() && incoming.cover_art.is_some())
                || (game.metadata.background_art.is_none() && incoming.background_art.is_some())
                || (game.metadata.icon_art.is_none() && incoming.icon_art.is_some())
                || (game.metadata.description.is_none() && incoming.description.is_some())
                || (game.metadata.developer.is_none() && incoming.developer.is_some())
                || (game.metadata.publisher.is_none() && incoming.publisher.is_some())
                || (game.metadata.release_date.is_none() && incoming.release_date.is_some())
                || (game.metadata.genres.is_empty() && !incoming.genres.is_empty())
            {
                database_for_app(&app)?
                    .save_enriched_metadata(&game.id, entry.metadata)
                    .map_err(|e| e.to_string())?;
                result.artwork_updated += 1;
            }
        }
    }
    if result.artwork_updated > 0 {
        let _ = app.emit("library-metadata-updated", ());
    }
    if !local_errors.is_empty() {
        result.error = Some(local_errors.join("; "));
    }
    let games = database_for_app(&app)?
        .get_all_games()
        .map_err(|e| e.to_string())?;
    let mut requests = 0;
    for game in games
        .into_iter()
        .filter(|g| g.provider_game_id.provider == ProviderId::Steam)
    {
        let recent = game.metadata.source.as_deref() == Some("Steam Store")
            && game
                .metadata
                .updated_at
                .as_deref()
                .and_then(|s| s.parse::<i64>().ok())
                .is_some_and(|stamp| stamp <= now && now - stamp < 7 * 86400);
        if recent {
            continue;
        }
        let id = &game.provider_game_id.external_id;
        if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) {
            result.unavailable += 1;
            continue;
        }
        if requests > 0 {
            tokio::time::sleep(Duration::from_millis(1200)).await;
        }
        requests += 1;
        match gcc_library::metadata::fetch_steam_details(id).await {
            Ok(Some(metadata)) => {
                database_for_app(&app)?
                    .save_enriched_metadata(&game.id, metadata)
                    .map_err(|e| e.to_string())?;
                result.updated += 1;
                if result.updated == 1 || result.updated % 10 == 0 {
                    let _ = app.emit("library-metadata-updated", ());
                }
            }
            Ok(None) => result.unavailable += 1,
            Err(error) => {
                result.error = Some(match result.error {
                    Some(local) => format!("{local}; {error}"),
                    None => error,
                });
                break;
            }
        }
    }
    let _ = app.emit("library-metadata-updated", ());
    Ok(result)
}

#[tauri::command]
pub fn initialize_library(app: tauri::AppHandle) -> Result<bool, String> {
    let mut database = database_for_app(&app)?;
    if !database
        .needs_initial_scan()
        .map_err(|error| format!("Could not read library initialization state: {error}"))?
    {
        return Ok(false);
    }
    let scan = scan_library(&database)?;
    database
        .sync_discovered_games(&scan.games, &scan.scanned_providers)
        .map_err(|error| format!("Could not save initial library scan: {error}"))?;
    database
        .record_provider_scan(&scan)
        .map_err(|error| format!("Could not save provider scan state: {error}"))?;
    Ok(true)
}

#[tauri::command]
pub fn refresh_library(app: tauri::AppHandle) -> Result<LibraryScanResult, String> {
    let mut database = database_for_app(&app)?;
    let scan = scan_library(&database)?;
    database
        .sync_discovered_games(&scan.games, &scan.scanned_providers)
        .map_err(|error| format!("Could not save refreshed library: {error}"))?;
    database
        .record_provider_scan(&scan)
        .map_err(|error| format!("Could not save provider scan state: {error}"))?;
    let games = database
        .get_all_games()
        .map_err(|error| format!("Could not read refreshed library: {error}"))?;
    Ok(LibraryScanResult { games, ..scan })
}

#[tauri::command]
pub fn get_game_sessions(
    app: tauri::AppHandle,
    id: Option<GameId>,
) -> Result<Vec<GameSessionRecord>, String> {
    database_for_app(&app)?
        .get_sessions(id.as_ref())
        .map_err(|error| format!("Could not read game session history: {error}"))
}

#[tauri::command]
pub fn set_game_cover(app: tauri::AppHandle, id: GameId, url: String) -> Result<(), String> {
    let url = url.trim();
    let parsed = reqwest::Url::parse(url).ok();
    if url.len() > 2048
        || url.chars().any(char::is_whitespace)
        || !parsed.is_some_and(|url| {
            url.scheme() == "https"
                && url.host_str().is_some()
                && url.username().is_empty()
                && url.password().is_none()
        })
    {
        return Err("Enter a valid HTTPS image URL.".into());
    }
    database_for_app(&app)?
        .set_cover_art(&id, url)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_game_favorite(
    app: tauri::AppHandle,
    id: GameId,
    is_favorite: bool,
) -> Result<(), String> {
    database_for_app(&app)?
        .set_favorite(&id, is_favorite)
        .map_err(|error| format!("Could not save favorite: {error}"))
}

#[tauri::command]
pub fn migrate_legacy_favorites(
    app: tauri::AppHandle,
    ids: Vec<String>,
) -> Result<Vec<String>, String> {
    database_for_app(&app)?
        .migrate_legacy_favorites(&ids)
        .map_err(|error| format!("Could not migrate saved favorites: {error}"))
}

#[tauri::command]
pub fn import_manual_game(
    app: tauri::AppHandle,
    path: String,
    title: Option<String>,
) -> Result<GameEntry, String> {
    let provider = ManualProvider;
    let game = provider
        .import(std::path::Path::new(&path), title.as_deref())
        .map_err(|error| error.to_string())?;
    let mut database = database_for_app(&app)?;
    let identity = game.provider_game_id.clone();
    database
        .sync_discovered_games(&[game], &[ProviderId::Manual])
        .map_err(|error| format!("Could not save imported game: {error}"))?;
    database
        .get_all_games()
        .map_err(|error| format!("Could not read imported game: {error}"))?
        .into_iter()
        .find(|stored| stored.provider_game_id == identity)
        .ok_or_else(|| "Imported game was not found after saving.".into())
}

#[tauri::command]
pub fn choose_game_executable() -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let script = "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Windows.Forms; $picker = New-Object System.Windows.Forms.OpenFileDialog; $picker.Title = 'Select a game executable'; $picker.Filter = 'Executable files (*.exe)|*.exe|All files (*.*)|*.*'; if ($picker.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Write($picker.FileName) }";
        let output = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-STA", "-Command", script])
            .output()
            .map_err(|error| format!("Could not open the game file picker: {error}"))?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
        }
        let path = String::from_utf8_lossy(&output.stdout)
            .trim_end_matches(|character| character == '\r' || character == '\n')
            .to_owned();
        return Ok((!path.is_empty()).then_some(path));
    }

    #[cfg(target_os = "linux")]
    {
        let (program, args): (&str, &[&str]) = if std::process::Command::new("zenity")
            .arg("--version")
            .output()
            .is_ok()
        {
            (
                "zenity",
                &["--file-selection", "--title=Select a game executable"],
            )
        } else if std::process::Command::new("kdialog")
            .arg("--version")
            .output()
            .is_ok()
        {
            (
                "kdialog",
                &[
                    "--getopenfilename",
                    "",
                    "*",
                    "--title",
                    "Select a game executable",
                ],
            )
        } else {
            return Err(
                "No native file picker is available. Install zenity or kdialog, then try again."
                    .into(),
            );
        };
        let output = std::process::Command::new(program)
            .args(args)
            .output()
            .map_err(|error| format!("Could not open the game file picker: {error}"))?;
        if output.status.code() == Some(1) {
            return Ok(None);
        }
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
        }
        let path = String::from_utf8_lossy(&output.stdout)
            .trim_end_matches(|character| character == '\r' || character == '\n')
            .to_owned();
        return Ok((!path.is_empty()).then_some(path));
    }

    #[cfg(target_os = "macos")]
    {
        let output = std::process::Command::new("osascript")
            .args([
                "-e",
                "POSIX path of (choose file with prompt \"Select a game executable\")",
            ])
            .output()
            .map_err(|error| format!("Could not open the game file picker: {error}"))?;
        if !output.status.success() {
            return Ok(None);
        }
        let path = String::from_utf8_lossy(&output.stdout)
            .trim_end_matches(|character| character == '\r' || character == '\n')
            .to_owned();
        return Ok((!path.is_empty()).then_some(path));
    }

    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        Err("Manual executable picking is not supported on this operating system.".into())
    }
}

#[tauri::command]
pub async fn launch_game_by_id(
    app: tauri::AppHandle,
    id: GameId,
    arguments: Option<Vec<String>>,
) -> Result<LaunchOutcome, String> {
    let launch_app = app.clone();
    let launch_id = id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        launch_game_internal(launch_app, launch_id, arguments)
    })
    .await
    .map_err(|error| format!("Launch worker failed: {error}"))?;
    if let Err(reason) = &result {
        // Early failures (library access, session persistence, etc.) must also
        // terminate the UI's requested state.
        let _ = app.emit(
            "game-launch-lifecycle",
            LaunchOutcome::Failed {
                game_id: id,
                game_title: None,
                reason: reason.clone(),
            },
        );
    }
    result
}

fn launch_game_internal(
    app: tauri::AppHandle,
    id: GameId,
    arguments: Option<Vec<String>>,
) -> Result<LaunchOutcome, String> {
    use tauri_plugin_opener::OpenerExt;

    let launch_token = uuid::Uuid::new_v4();
    let requested = LaunchOutcome::Requested {
        game_id: id.clone(),
        launch_token,
    };
    let _ = app.emit("game-launch-lifecycle", requested);
    let database = database_for_app(&app)?;
    let game = database
        .get_all_games()
        .map_err(|error| format!("Could not read the game library: {error}"))?
        .into_iter()
        .find(|game| game.id == id)
        .ok_or_else(|| format!("Game {id} was not found in the saved library."))?;
    // An opted-in pre-launch backup must succeed before the game starts.
    match super::saves::automatic_backup(&id.to_string(), true) {
        Ok(Some(_)) => {
            let _ = app.emit(
                "save-auto-backup-result",
                serde_json::json!({"game_id": id, "ok": true}),
            );
        }
        Ok(None) => {}
        Err(error) => {
            return Err(format!(
                "Pre-launch save backup failed. Launch stopped to protect your saves: {error}"
            ))
        }
    }
    let store_candidates = if matches!(
        &game.launch_action,
        gcc_core::LaunchAction::StoreUri { .. }
            | gcc_core::LaunchAction::RiotClient { .. }
            | gcc_core::LaunchAction::XboxApp { .. }
    ) {
        game.install_directory
            .as_deref()
            .map(|directory| discover_game_executables(std::path::Path::new(directory)))
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    let preexisting_candidate_pids = if store_candidates.is_empty() {
        None
    } else {
        Some(candidate_process_ids(&store_candidates))
    };
    let request = LaunchRequest {
        game_id: id.clone(),
        launch_token,
        arguments: arguments.unwrap_or_default(),
    };
    let mut session = GameSessionRecord {
        id: launch_token,
        game_id: id.clone(),
        status: GameSessionStatus::Requested,
        started_at: gcc_database::timestamp_now(),
        ended_at: None,
        playtime_seconds: 0,
        process_pid: None,
        details: serde_json::json!({}),
    };
    database
        .insert_session(&session)
        .map_err(|error| format!("Could not record launch request: {error}"))?;

    let mut store_handoff_verification = None;
    let launch_result = {
        let mut launcher_guard = LAUNCHER.lock().map_err(|error| error.to_string())?;
        if launcher_guard.is_none() {
            *launcher_guard = Some(LauncherService::new());
        }
        launcher_guard
            .as_ref()
            .unwrap()
            .launch(&game, &request, |uri| {
                app.opener()
                    .open_url(uri.to_owned(), None::<&str>)
                    .map_err(|error| store_handoff_error(game.provider_game_id.provider, error))
            })
    };

    let outcome = match launch_result {
        Ok(LaunchExecution::Started {
            mut outcome,
            mut child,
        }) => {
            let (game_id, game_title, process, session_id) = match &outcome {
                LaunchOutcome::Running {
                    game_id,
                    game_title,
                    process,
                    session_id,
                    ..
                } => (
                    game_id.clone(),
                    game_title.clone(),
                    process.clone(),
                    *session_id,
                ),
                _ => return Err("Launcher returned an invalid direct-process result.".into()),
            };
            session.status = GameSessionStatus::Running;
            session.process_pid = Some(process.pid);
            super::session_recovery::record_identity(&mut session);
            if let Err(error) = database.insert_session(&session) {
                eprintln!("GCC could not persist running session {session_id}: {error}");
                let warning = format!("Could not persist the running session: {error}");
                if let LaunchOutcome::Running { tracking_error, .. } = &mut outcome {
                    *tracking_error = Some(warning.clone());
                }
                session.details = serde_json::json!({ "tracking_error": warning });
            }
            let app_handle = app.clone();
            let mut exit_session = session.clone();
            let exit_game_id = game_id;
            let exit_game_title = game_title;
            let exit_process = process.clone();
            let executable_path = match &game.launch_action {
                gcc_core::LaunchAction::Executable { path } => path.clone(),
                _ => exit_game_title.clone(),
            };
            let started_at = std::time::Instant::now();
            if let Err(error) = std::thread::Builder::new()
                .name(format!("gcc-game-watch-{}", process.pid))
                .spawn(move || {
                    let pid = child.id();
                    let _game_mode =
                        GameModeLease::start(&exit_game_id.to_string(), pid, &executable_path);
                    super::frames::start_for_session(app_handle.clone(), pid, exit_session.id);
                    match child.wait() {
                        Ok(status) => {
                            let exit_code = status.code();
                            let playtime_seconds = started_at.elapsed().as_secs();
                            exit_session.status = GameSessionStatus::Exited;
                            exit_session.ended_at = Some(gcc_database::timestamp_now());
                            exit_session.playtime_seconds = playtime_seconds;
                            exit_session.details = serde_json::json!({ "exit_code": exit_code });
                            let tracking_error = match database_for_app(&app_handle) {
                                Ok(database) => match database.insert_session(&exit_session) {
                                    Ok(()) => None,
                                    Err(error) => {
                                        let warning = format!(
                                            "Could not persist completed game session: {error}"
                                        );
                                        eprintln!("GCC {warning}");
                                        Some(warning)
                                    }
                                },
                                Err(error) => {
                                    Some(format!("Could not open session database: {error}"))
                                }
                            };
                            backup_after_verified_exit(app_handle.clone(), exit_game_id.clone());
                            let _ = app_handle.emit(
                                "game-launch-lifecycle",
                                LaunchOutcome::Exited {
                                    game_id: exit_game_id,
                                    game_title: exit_game_title,
                                    process: exit_process,
                                    exit_code,
                                    playtime_seconds,
                                    tracking_error,
                                },
                            );
                        }
                        Err(error) => {
                            let mut warning =
                                format!("Could not verify game process exit: {error}");
                            exit_session.details = serde_json::json!({ "tracking_error": warning });
                            let tracking_result =
                                database_for_app(&app_handle).and_then(|database| {
                                    database
                                        .insert_session(&exit_session)
                                        .map_err(|error| error.to_string())
                                });
                            if let Err(error) = tracking_result {
                                warning.push_str(&format!(
                                    "; could not persist tracking state: {error}"
                                ));
                            }
                            let _ = app_handle.emit(
                                "game-launch-lifecycle",
                                LaunchOutcome::Running {
                                    game_id: exit_game_id,
                                    game_title: exit_game_title,
                                    process: exit_process.clone(),
                                    session_id: exit_process.launch_token,
                                    tracking_error: Some(warning),
                                },
                            );
                        }
                    }
                })
            {
                eprintln!(
                    "GCC could not monitor launched process {}: {error}",
                    process.pid
                );
                let mut warning = format!("Could not monitor the game process: {error}");
                session.details = serde_json::json!({ "tracking_error": warning });
                let tracking_result = database_for_app(&app).and_then(|database| {
                    database
                        .insert_session(&session)
                        .map_err(|error| error.to_string())
                });
                if let Err(error) = tracking_result {
                    warning.push_str(&format!("; could not persist tracking state: {error}"));
                }
                if let LaunchOutcome::Running { tracking_error, .. } = &mut outcome {
                    *tracking_error = Some(warning);
                }
            }
            outcome
        }
        Ok(LaunchExecution::HandedOff(outcome)) => {
            session.status = GameSessionStatus::ClientHandoff;
            session.ended_at = None;
            session.details = serde_json::json!({ "verification": "pending" });
            database
                .insert_session(&session)
                .map_err(|error| format!("Could not save client handoff: {error}"))?;
            let provider = match &outcome {
                LaunchOutcome::ClientHandoff { provider, .. } => *provider,
                _ => return Err("Launcher returned an invalid store handoff result.".into()),
            };
            if store_candidates.is_empty() {
                if let Some(error) = persist_unverified_store_handoff(
                    &app,
                    &mut session,
                    "No candidate game executable was found in the installation directory.".into(),
                ) {
                    eprintln!("GCC {error}");
                }
            } else {
                match &preexisting_candidate_pids {
                    Some(Ok(pids)) => {
                        store_handoff_verification = Some((
                            session.clone(),
                            game.id.clone(),
                            game.title.clone(),
                            provider,
                            store_candidates.clone(),
                            pids.clone(),
                        ));
                    }
                    Some(Err(error)) => {
                        if let Some(persist_error) = persist_unverified_store_handoff(
                            &app,
                            &mut session,
                            format!(
                                "Could not snapshot running game processes before handoff: {error}"
                            ),
                        ) {
                            eprintln!("GCC {persist_error}");
                        }
                    }
                    None => {
                        if let Some(persist_error) = persist_unverified_store_handoff(
                            &app,
                            &mut session,
                            "Could not snapshot running game processes before handoff.".into(),
                        ) {
                            eprintln!("GCC {persist_error}");
                        }
                    }
                }
            }
            outcome
        }
        Ok(LaunchExecution::Unsupported(outcome)) => {
            session.status = GameSessionStatus::Failed;
            session.ended_at = Some(gcc_database::timestamp_now());
            database
                .insert_session(&session)
                .map_err(|error| format!("Could not save failed launch: {error}"))?;
            outcome
        }
        Err(error) => {
            session.status = GameSessionStatus::Failed;
            session.ended_at = Some(gcc_database::timestamp_now());
            session.details = serde_json::json!({ "reason": error.to_string() });
            database.insert_session(&session).map_err(|db_error| {
                format!("Launch failed ({error}); could not save failure: {db_error}")
            })?;
            LaunchOutcome::Failed {
                game_id: id,
                game_title: Some(game.title),
                reason: error.to_string(),
            }
        }
    };
    let _ = app.emit("game-launch-lifecycle", outcome.clone());
    if let Some((session, game_id, game_title, provider, candidates, preexisting_pids)) =
        store_handoff_verification
    {
        let verifier_app = app.clone();
        let mut failed_session = session.clone();
        let spawn_result = std::thread::Builder::new()
            .name(format!("gcc-store-watch-{}", session.id))
            .spawn(move || {
                verify_store_handoff(
                    verifier_app,
                    session,
                    game_id,
                    game_title,
                    provider,
                    candidates,
                    preexisting_pids,
                )
            });
        if let Err(error) = spawn_result {
            if let Some(persist_error) = persist_unverified_store_handoff(
                &app,
                &mut failed_session,
                format!("Could not start the game process verifier: {error}"),
            ) {
                eprintln!("GCC {persist_error}");
            }
            let _ = app.emit("game-launch-lifecycle", outcome.clone());
        }
    }
    Ok(outcome)
}

fn store_handoff_error(
    provider: gcc_core::ProviderId,
    error: tauri_plugin_opener::Error,
) -> String {
    #[cfg(windows)]
    if matches!(
        &error,
        tauri_plugin_opener::Error::Io(io) if io.raw_os_error() == Some(1223)
    ) {
        let client = provider.as_str();
        return format!(
            "Windows canceled the {client} launch request (error 1223). If a Windows security or confirmation prompt was dismissed, open {client} normally and retry. GCC did not start the game and will not bypass Windows prompts."
        );
    }

    format!("Could not hand off to the installed store client: {error}")
}

#[tauri::command]
pub fn get_gamemode_config() -> Result<GameModeConfig, String> {
    let mut launcher_guard = LAUNCHER.lock().map_err(|error| error.to_string())?;
    if launcher_guard.is_none() {
        *launcher_guard = Some(LauncherService::new());
    }
    launcher_guard
        .as_ref()
        .unwrap()
        .game_mode
        .get_config()
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn update_gamemode_config(config: GameModeConfig) -> Result<(), String> {
    let mut launcher_guard = LAUNCHER.lock().map_err(|error| error.to_string())?;
    if launcher_guard.is_none() {
        *launcher_guard = Some(LauncherService::new());
    }
    launcher_guard
        .as_ref()
        .unwrap()
        .game_mode
        .update_config(&config)
        .map_err(|error| error.to_string())
}
