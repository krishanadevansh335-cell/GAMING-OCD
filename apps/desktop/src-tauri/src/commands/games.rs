use gcc_core::{
    GameEntry, GameId, GameSessionRecord, GameSessionStatus, LaunchOutcome, LaunchRequest,
    LibraryScanResult, ProviderId,
};
use gcc_database::LocalDatabase;
use gcc_game_mode::GameModeConfig;
use gcc_launcher::{LaunchExecution, LauncherService};
use gcc_library::{provider_capabilities, scan_installed_games, ManualProvider};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

static LAUNCHER: Mutex<Option<LauncherService>> = Mutex::new(None);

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

fn database_for_app(app: &tauri::AppHandle) -> Result<LocalDatabase, String> {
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
    let games = database
        .get_all_games()
        .map_err(|error| format!("Could not read the saved game library: {error}"))?;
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
pub fn initialize_library(app: tauri::AppHandle) -> Result<bool, String> {
    let mut database = database_for_app(&app)?;
    if !database
        .needs_initial_scan()
        .map_err(|error| format!("Could not read library initialization state: {error}"))?
    {
        return Ok(false);
    }
    let scan = scan_installed_games();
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
    let scan = scan_installed_games();
    let mut database = database_for_app(&app)?;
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
pub fn launch_game_by_id(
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
                    .map_err(|error| {
                        format!("Could not hand off to the installed store client: {error}")
                    })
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
            let started_at = std::time::Instant::now();
            if let Err(error) = std::thread::Builder::new()
                .name(format!("gcc-game-watch-{}", process.pid))
                .spawn(move || match child.wait() {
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
                            Err(error) => Some(format!("Could not open session database: {error}")),
                        };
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
                        let mut warning = format!("Could not verify game process exit: {error}");
                        exit_session.details = serde_json::json!({ "tracking_error": warning });
                        let tracking_result = database_for_app(&app_handle).and_then(|database| {
                            database
                                .insert_session(&exit_session)
                                .map_err(|error| error.to_string())
                        });
                        if let Err(error) = tracking_result {
                            warning
                                .push_str(&format!("; could not persist tracking state: {error}"));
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
            // A handoff only proves GCC asked Steam/Epic/Heroic to launch the
            // game; it is not proof the game process actually started (the
            // client can be updating, show an anti-cheat splash, or fail
            // silently). Leave `ended_at` unset and keep verifying in the
            // background instead of recording this as a finished, successful
            // session.
            session.status = GameSessionStatus::ClientHandoff;
            database
                .insert_session(&session)
                .map_err(|error| format!("Could not save client handoff: {error}"))?;
            spawn_store_launch_verification(app.clone(), game.clone(), session.clone());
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
    Ok(outcome)
}

/// After a Steam/Epic/Heroic store handoff, watches for the game's own
/// process to actually appear (and later exit), updating the saved session
/// and emitting `game-launch-lifecycle` events as GCC learns more — the same
/// way a direct executable launch already does. Runs on a background thread
/// so the handoff itself stays fast; errors are logged rather than
/// propagated, since GCC already reported the handoff succeeded.
fn spawn_store_launch_verification(
    app: tauri::AppHandle,
    game: GameEntry,
    session: GameSessionRecord,
) {
    const VERIFICATION_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(120);

    let Some(install_directory) = game.install_directory.clone() else {
        return;
    };
    let candidates = gcc_library::discover_game_executables(std::path::Path::new(&install_directory));
    if candidates.is_empty() {
        eprintln!(
            "GCC could not find a candidate executable under {install_directory} to verify {} started.",
            game.title
        );
        return;
    }

    let launch_token = session.id;
    let game_id = game.id;
    let game_title = game.title;

    let spawned = std::thread::Builder::new()
        .name(format!("gcc-store-launch-verify-{launch_token}"))
        .spawn(move || {
            let Some((pid, _exe_name)) =
                gcc_launcher::wait_for_candidate_process(&candidates, VERIFICATION_TIMEOUT)
            else {
                let mut unverified = session.clone();
                unverified.ended_at = Some(gcc_database::timestamp_now());
                unverified.details = serde_json::json!({
                    "tracking_error": "Handed the launch request to the store client, but could not confirm the game process started before the verification window ran out."
                });
                if let Ok(database) = database_for_app(&app) {
                    if let Err(error) = database.insert_session(&unverified) {
                        eprintln!(
                            "GCC could not persist unverified handoff session {launch_token}: {error}"
                        );
                    }
                }
                return;
            };

            let process = gcc_core::ProcessIdentity { pid, launch_token };
            let mut running_session = session.clone();
            running_session.status = GameSessionStatus::Running;
            running_session.process_pid = Some(pid);
            if let Ok(database) = database_for_app(&app) {
                if let Err(error) = database.insert_session(&running_session) {
                    eprintln!("GCC could not persist running handoff session {launch_token}: {error}");
                }
            }
            let _ = app.emit(
                "game-launch-lifecycle",
                LaunchOutcome::Running {
                    game_id: game_id.clone(),
                    game_title: game_title.clone(),
                    process: process.clone(),
                    session_id: launch_token,
                    tracking_error: None,
                },
            );

            let started_at = std::time::Instant::now();
            while gcc_launcher::is_candidate_process_running(pid) {
                std::thread::sleep(std::time::Duration::from_secs(3));
            }
            let playtime_seconds = started_at.elapsed().as_secs();

            let mut exited_session = running_session;
            exited_session.status = GameSessionStatus::Exited;
            exited_session.ended_at = Some(gcc_database::timestamp_now());
            exited_session.playtime_seconds = playtime_seconds;
            let tracking_error = match database_for_app(&app) {
                Ok(database) => database.insert_session(&exited_session).err().map(|error| {
                    format!("Could not persist completed store-launch session: {error}")
                }),
                Err(error) => Some(format!("Could not open session database: {error}")),
            };
            let _ = app.emit(
                "game-launch-lifecycle",
                LaunchOutcome::Exited {
                    game_id,
                    game_title,
                    process,
                    exit_code: None,
                    playtime_seconds,
                    tracking_error,
                },
            );
        });

    if let Err(error) = spawned {
        eprintln!("GCC could not start store-launch verification thread: {error}");
    }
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
