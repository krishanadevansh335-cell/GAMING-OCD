use gcc_core::{
    GameEntry, GccError, LaunchAction, LaunchOutcome, LaunchRequest, ProcessIdentity, ProviderId,
    Result,
};
use gcc_game_mode::GameModeController;
use std::path::Path;
use std::process::{Child, Command};
use std::time::{Duration, Instant};

pub struct LauncherService {
    /// Kept for the existing Game Mode settings screen. Launching does not start
    /// a Game Mode session until process suspension has passed its safety gate.
    pub game_mode: GameModeController,
}

pub enum LaunchExecution {
    Started {
        outcome: LaunchOutcome,
        child: Child,
    },
    HandedOff(LaunchOutcome),
    Unsupported(LaunchOutcome),
}

impl Default for LauncherService {
    fn default() -> Self {
        Self::new()
    }
}

impl LauncherService {
    pub fn new() -> Self {
        Self {
            game_mode: GameModeController::new(),
        }
    }

    pub fn launch<F>(
        &self,
        game: &GameEntry,
        request: &LaunchRequest,
        handoff: F,
    ) -> Result<LaunchExecution>
    where
        F: FnOnce(&str) -> std::result::Result<(), String>,
    {
        self.launch_with_context(game, request, handoff, ensure_steam_launch_context)
    }

    fn launch_with_context<F, C>(
        &self,
        game: &GameEntry,
        request: &LaunchRequest,
        handoff: F,
        check_steam_context: C,
    ) -> Result<LaunchExecution>
    where
        F: FnOnce(&str) -> std::result::Result<(), String>,
        C: FnOnce() -> Result<()>,
    {
        if request.game_id != game.id {
            return Err(GccError::Launch(
                "Launch request game identity does not match the selected game.".into(),
            ));
        }
        if !game.is_installed {
            return Err(GccError::Launch(format!(
                "{} is not currently installed.",
                game.title
            )));
        }

        match &game.launch_action {
            LaunchAction::XboxApp { aumid } => {
                let valid_id = aumid.split_once('!').is_some_and(|(family, app)| {
                    !family.is_empty()
                        && !app.is_empty()
                        && !app.contains('!')
                        && family
                            .bytes()
                            .chain(app.bytes())
                            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
                });
                if game.provider_game_id.provider != ProviderId::Xbox
                    || !valid_id
                    || game.provider_game_id.external_id != *aumid
                    || !request.arguments.is_empty()
                    || !game.launch_arguments.is_empty()
                {
                    return Err(GccError::Launch(
                        "Xbox launch identity is invalid. Rescan the library.".into(),
                    ));
                }
                #[cfg(windows)]
                {
                    let root = std::env::var_os("SystemRoot").ok_or_else(|| {
                        GccError::Launch("Windows system directory is unavailable.".into())
                    })?;
                    Command::new(Path::new(&root).join("explorer.exe"))
                        .arg(format!("shell:AppsFolder\\{aumid}"))
                        .spawn()
                        .map_err(|error| {
                            GccError::Launch(format!("Could not open the Xbox game: {error}"))
                        })?;
                    Ok(LaunchExecution::HandedOff(LaunchOutcome::ClientHandoff {
                        game_id: game.id.clone(),
                        game_title: game.title.clone(),
                        provider: ProviderId::Xbox,
                    }))
                }
                #[cfg(not(windows))]
                Err(GccError::Launch("Xbox games require Windows.".into()))
            }
            LaunchAction::RiotClient {
                path,
                product,
                patchline,
            } => {
                if game.provider_game_id.provider != ProviderId::Riot
                    || !request.arguments.is_empty()
                    || !game.launch_arguments.is_empty()
                    || !matches!(
                        product.as_str(),
                        "valorant" | "league_of_legends" | "legends_of_runeterra"
                    )
                    || patchline != "live"
                    || game.provider_game_id.external_id != format!("{product}.{patchline}")
                    || !Path::new(path)
                        .file_name()
                        .is_some_and(|name| name.eq_ignore_ascii_case("RiotClientServices.exe"))
                    || !Path::new(path).is_file()
                    || !game
                        .install_directory
                        .as_deref()
                        .is_some_and(|dir| Path::new(dir).is_dir())
                {
                    return Err(GccError::Launch("Riot Client installation or launch details are invalid. Rescan the library.".into()));
                }
                Command::new(path)
                    .arg(format!("--launch-product={product}"))
                    .arg(format!("--launch-patchline={patchline}"))
                    .spawn()
                    .map_err(|error| {
                        GccError::Launch(format!("Could not open Riot Client: {error}"))
                    })?;
                Ok(LaunchExecution::HandedOff(LaunchOutcome::ClientHandoff {
                    game_id: game.id.clone(),
                    game_title: game.title.clone(),
                    provider: ProviderId::Riot,
                }))
            }
            LaunchAction::Executable { path } => {
                validate_arguments(&game.launch_arguments, &request.arguments)?;
                let executable = Path::new(path);
                if !executable.is_file() {
                    return Err(GccError::Launch(format!(
                        "The installed executable for {} was not found: {path}",
                        game.title
                    )));
                }
                let mut command = Command::new(executable);
                command
                    .args(&game.launch_arguments)
                    .args(&request.arguments);
                let child = command.spawn().map_err(|error| {
                    GccError::Launch(format!("Could not start {}: {error}", game.title))
                })?;
                let pid = child.id();
                if pid == 0 {
                    return Err(GccError::Launch(
                        "The operating system returned an invalid process identity.".into(),
                    ));
                }
                let outcome = LaunchOutcome::Running {
                    game_id: game.id.clone(),
                    game_title: game.title.clone(),
                    process: ProcessIdentity {
                        pid,
                        launch_token: request.launch_token,
                    },
                    session_id: request.launch_token,
                    tracking_error: None,
                };
                Ok(LaunchExecution::Started { outcome, child })
            }
            LaunchAction::StoreUri { uri } => {
                if game.provider_game_id.provider == ProviderId::Steam {
                    check_steam_context()?;
                }
                if !game.launch_arguments.is_empty() || !request.arguments.is_empty() {
                    return Ok(LaunchExecution::Unsupported(LaunchOutcome::Failed {
                        game_id: game.id.clone(),
                        game_title: Some(game.title.clone()),
                        reason: "This store handoff does not support direct process arguments."
                            .into(),
                    }));
                }
                let install_directory = game.install_directory.as_deref().ok_or_else(|| {
                    GccError::Launch(format!(
                        "Install directory is not configured for {}.",
                        game.title
                    ))
                })?;
                if !Path::new(install_directory).is_dir() {
                    return Err(GccError::Launch(format!(
                        "The installation directory for {} was not found: {install_directory}",
                        game.title
                    )));
                }
                validate_store_uri(game.provider_game_id.provider, uri)?;
                if game.provider_game_id.provider == ProviderId::Amazon
                    && uri != &format!("amazon-games://play/{}", game.provider_game_id.external_id)
                {
                    return Err(GccError::Launch(
                        "Amazon Games launch identity does not match the selected game.".into(),
                    ));
                }
                if game.provider_game_id.provider == ProviderId::Itch
                    && uri
                        != &format!(
                            "itch://install?game_id={}&launch",
                            game.provider_game_id.external_id
                        )
                {
                    return Err(GccError::Launch(
                        "itch.io launch identity does not match the selected game.".into(),
                    ));
                }
                handoff(uri).map_err(GccError::Launch)?;
                Ok(LaunchExecution::HandedOff(LaunchOutcome::ClientHandoff {
                    game_id: game.id.clone(),
                    game_title: game.title.clone(),
                    provider: game.provider_game_id.provider,
                }))
            }
            LaunchAction::Unsupported { reason } => {
                Ok(LaunchExecution::Unsupported(LaunchOutcome::Failed {
                    game_id: game.id.clone(),
                    game_title: Some(game.title.clone()),
                    reason: reason.clone(),
                }))
            }
        }
    }
}

fn ensure_steam_launch_context() -> Result<()> {
    #[cfg(target_os = "windows")]
    {
        let current_integrity = platform_windows::current_process_integrity_rid()
            .map_err(|error| GccError::Launch(error.to_string()))?;
        if !steam_launch_context_is_restricted(current_integrity) {
            return Ok(());
        }

        return Err(GccError::Launch(
            "Steam launch blocked because GAMING-OCD is running with a low-integrity Windows token. Steam may inherit this restricted context and fail to access the user's normal registry and files. Close this sandboxed/dev launch and start GAMING-OCD from Windows normally. Administrator rights are not required.".into(),
        ));
    }

    #[cfg(not(target_os = "windows"))]
    Ok(())
}

fn steam_launch_context_is_restricted(current_integrity: u32) -> bool {
    current_integrity < platform_windows::MEDIUM_INTEGRITY_RID
}

/// Returns a running process whose executable name is among the store game's
/// locally discovered executable candidates. Process enumeration is read-only.
pub fn find_candidate_process(candidates: &[String]) -> Result<Option<(u32, String)>> {
    find_candidate_process_excluding(candidates, &[])
}

/// Captures the PIDs of matching processes before a store handoff so an
/// already-running copy of a game cannot be mistaken for the new launch.
pub fn candidate_process_ids(candidates: &[String]) -> Result<Vec<u32>> {
    let normalized_candidates = normalize_candidates(candidates);
    if normalized_candidates.is_empty() {
        return Ok(Vec::new());
    }
    Ok(enumerate_process_names()?
        .into_iter()
        .filter_map(|(pid, names)| {
            names
                .iter()
                .any(|name| candidate_matches(name, &normalized_candidates))
                .then_some(pid)
        })
        .collect())
}

fn find_candidate_process_excluding(
    candidates: &[String],
    excluded_pids: &[u32],
) -> Result<Option<(u32, String)>> {
    let normalized_candidates = normalize_candidates(candidates);
    if normalized_candidates.is_empty() {
        return Ok(None);
    }
    Ok(find_candidate_process_in_snapshot(
        &enumerate_process_names()?,
        &normalized_candidates,
        excluded_pids,
    ))
}

fn find_candidate_process_in_snapshot(
    processes: &[(u32, Vec<String>)],
    normalized_candidates: &[String],
    excluded_pids: &[u32],
) -> Option<(u32, String)> {
    for (pid, names) in processes {
        if excluded_pids.contains(pid) {
            continue;
        }
        if let Some(name) = names
            .iter()
            .find(|name| candidate_matches(name, &normalized_candidates))
        {
            return Some((*pid, normalize_executable_name(name)));
        }
    }
    None
}

fn normalize_candidates(candidates: &[String]) -> Vec<String> {
    candidates
        .iter()
        .map(|candidate| normalize_executable_name(candidate))
        .filter(|candidate| !candidate.is_empty())
        .collect()
}

fn candidate_matches(name: &str, normalized_candidates: &[String]) -> bool {
    let normalized_name = normalize_executable_name(name);
    normalized_candidates
        .iter()
        .any(|candidate| candidate.eq_ignore_ascii_case(&normalized_name))
}

/// Polls for a matching process that was not present in the pre-handoff
/// snapshot. Existing copies remain ignored for the entire polling window.
pub fn wait_for_new_candidate_process(
    candidates: &[String],
    preexisting_pids: &[u32],
    timeout: Duration,
    poll_interval: Duration,
) -> Result<Option<(u32, String)>> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(process) = find_candidate_process_excluding(candidates, preexisting_pids)? {
            return Ok(Some(process));
        }
        if Instant::now() >= deadline {
            return Ok(None);
        }
        std::thread::sleep(poll_interval.max(Duration::from_millis(10)));
    }
}

/*
 * Kept as a general-purpose helper for callers that do not have a pre-launch
 * process snapshot.
 */

/// Polls for the first matching game process until the timeout expires.
pub fn wait_for_candidate_process(
    candidates: &[String],
    timeout: Duration,
    poll_interval: Duration,
) -> Result<Option<(u32, String)>> {
    let deadline = Instant::now() + timeout;
    loop {
        if let Some(process) = find_candidate_process(candidates)? {
            return Ok(Some(process));
        }
        if Instant::now() >= deadline {
            return Ok(None);
        }
        std::thread::sleep(poll_interval.max(Duration::from_millis(10)));
    }
}

/// Checks whether a previously observed candidate PID is still alive under
/// the same executable name, avoiding a false positive if Windows reuses it.
pub fn is_candidate_process_running(pid: u32, candidates: &[String]) -> Result<bool> {
    if candidates.is_empty() {
        return Ok(false);
    }
    let normalized_candidates = candidates
        .iter()
        .map(|candidate| normalize_executable_name(candidate))
        .collect::<Vec<_>>();
    Ok(enumerate_process_names()?
        .iter()
        .any(|(running_pid, names)| {
            *running_pid == pid
                && names.iter().any(|name| {
                    let normalized_name = normalize_executable_name(name);
                    normalized_candidates
                        .iter()
                        .any(|candidate| candidate.eq_ignore_ascii_case(&normalized_name))
                })
        }))
}

fn normalize_executable_name(value: &str) -> String {
    value
        .trim_matches(['"', '\''])
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(value)
        .to_ascii_lowercase()
}

fn enumerate_process_names() -> Result<Vec<(u32, Vec<String>)>> {
    #[cfg(target_os = "windows")]
    {
        platform_windows::ProcessFreezer::new()
            .enumerate_running_processes()
            .map(|processes| {
                processes
                    .into_iter()
                    .map(|(pid, name)| (pid, vec![name]))
                    .collect()
            })
    }
    #[cfg(target_os = "linux")]
    {
        platform_linux::enumerate_running_processes()
    }
    #[cfg(target_os = "macos")]
    {
        let output = Command::new("ps")
            .args(["-axo", "pid=,comm="])
            .output()
            .map_err(|error| {
                GccError::Platform(format!("Could not enumerate processes: {error}"))
            })?;
        if !output.status.success() {
            return Err(GccError::Platform(
                "Could not enumerate running processes.".into(),
            ));
        }
        let processes = String::from_utf8_lossy(&output.stdout)
            .lines()
            .filter_map(|line| {
                let mut fields = line.trim().splitn(2, char::is_whitespace);
                let pid = fields.next()?.parse::<u32>().ok()?;
                let name = fields.next()?.trim();
                (!name.is_empty()).then(|| (pid, vec![name.to_owned()]))
            })
            .collect();
        Ok(processes)
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux", target_os = "macos")))]
    {
        Ok(Vec::new())
    }
}

fn validate_arguments(configured: &[String], request: &[String]) -> Result<()> {
    let arguments = configured.iter().chain(request.iter());
    if configured.len() + request.len() > 128
        || arguments
            .clone()
            .any(|argument| argument.len() > 4096 || argument.contains('\0'))
        || arguments.map(String::len).sum::<usize>() > 32 * 1024
    {
        return Err(GccError::Launch(
            "Launch arguments exceed supported size limits or contain a null byte.".into(),
        ));
    }
    Ok(())
}

fn validate_store_uri(provider: ProviderId, uri: &str) -> Result<()> {
    if uri.chars().any(char::is_control) {
        return Err(GccError::Launch(
            "Store launch address contains invalid control characters.".into(),
        ));
    }
    let valid = match provider {
        ProviderId::Steam => uri.starts_with("steam://"),
        ProviderId::Epic => uri.starts_with("com.epicgames.launcher://apps/"),
        ProviderId::Heroic => uri.starts_with("heroic://launch?"),
        ProviderId::Ubisoft => uri
            .strip_prefix("uplay://launch/")
            .and_then(|value| value.strip_suffix("/0"))
            .is_some_and(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit())),
        ProviderId::BattleNet => matches!(
            uri.strip_prefix("battlenet://"),
            Some(
                "Pro"
                    | "Fen"
                    | "WoW"
                    | "WoWC"
                    | "D3"
                    | "WTCG"
                    | "Hero"
                    | "S2"
                    | "S1"
                    | "W3"
                    | "OSI"
            )
        ),
        ProviderId::Manual => false,
        ProviderId::Ea => false,
        ProviderId::Riot => false,
        ProviderId::Xbox => false,
        ProviderId::Amazon => uri.strip_prefix("amazon-games://play/").is_some_and(|id| {
            !id.is_empty()
                && id.len() <= 128
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b))
                && !id.starts_with('.')
                && !id.contains("..")
        }),
        ProviderId::Itch => uri
            .strip_prefix("itch://install?game_id=")
            .and_then(|value| value.strip_suffix("&launch"))
            .is_some_and(|id| {
                !id.is_empty() && id.len() <= 20 && id.bytes().all(|b| b.is_ascii_digit())
            }),
    };
    if !valid {
        return Err(GccError::Launch(format!(
            "Store launch address is not valid for provider {}.",
            provider.as_str()
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use gcc_core::{ExecutionTarget, GameId, GameMetadata, PlatformId, ProviderGameId};
    use uuid::Uuid;

    #[test]
    fn candidate_process_poll_finds_and_rechecks_the_current_process() {
        let executable = std::env::current_exe().unwrap();
        let name = executable
            .file_name()
            .unwrap()
            .to_string_lossy()
            .to_string();
        let candidates = vec![name];
        let (pid, _) = wait_for_candidate_process(
            &candidates,
            Duration::from_secs(1),
            Duration::from_millis(10),
        )
        .unwrap()
        .expect("the test process should match its own executable");
        assert_eq!(pid, std::process::id());
        assert!(is_candidate_process_running(pid, &candidates).unwrap());
        assert!(!is_candidate_process_running(0, &candidates).unwrap());
    }

    #[test]
    fn candidate_process_poll_times_out_without_fabricating_a_process() {
        let result = wait_for_candidate_process(
            &["gcc-no-such-game-process.exe".into()],
            Duration::from_millis(20),
            Duration::from_millis(10),
        )
        .unwrap();
        assert!(result.is_none());
    }

    #[test]
    fn candidate_process_poll_ignores_preexisting_processes() {
        let processes = vec![
            (100, vec!["game.exe".to_owned()]),
            (101, vec!["other.exe".to_owned()]),
        ];
        let candidates = vec!["game.exe".to_owned()];
        let normalized = normalize_candidates(&candidates);

        assert_eq!(
            find_candidate_process_in_snapshot(&processes, &normalized, &[100]),
            None
        );
        assert_eq!(
            find_candidate_process_in_snapshot(&processes, &normalized, &[]),
            Some((100, "game.exe".to_owned()))
        );
    }

    fn game(action: LaunchAction) -> GameEntry {
        let provider_game_id = ProviderGameId::new(ProviderId::Manual, "test");
        GameEntry {
            id: GameId::for_provider_game(&provider_game_id),
            provider_game_id,
            title: "Test Game".into(),
            platform: PlatformId::Manual,
            launcher: None,
            launch_action: action,
            install_directory: None,
            launch_arguments: vec!["--base".into()],
            target: ExecutionTarget::Unknown,
            is_favorite: false,
            is_installed: true,
            legacy_ids: vec![],
            metadata: GameMetadata::default(),
        }
    }

    #[test]
    fn unsupported_launch_has_a_reason_without_inventing_a_process() {
        let selected = game(LaunchAction::Unsupported {
            reason: "No runner".into(),
        });
        let request = LaunchRequest {
            game_id: selected.id.clone(),
            launch_token: Uuid::new_v4(),
            arguments: vec![],
        };
        let result = LauncherService::new()
            .launch(&selected, &request, |_| Ok(()))
            .unwrap();
        assert!(
            matches!(result, LaunchExecution::Unsupported(LaunchOutcome::Failed { reason, .. }) if reason == "No runner")
        );
    }

    #[test]
    fn store_handoff_is_reported_without_a_process_identity() {
        let provider_game_id = ProviderGameId::new(ProviderId::Steam, "123");
        let selected = GameEntry {
            id: GameId::for_provider_game(&provider_game_id),
            provider_game_id,
            title: "Steam Game".into(),
            platform: PlatformId::Steam,
            launcher: Some("Steam".into()),
            launch_action: LaunchAction::StoreUri {
                uri: "steam://rungameid/123".into(),
            },
            install_directory: Some(std::env::current_dir().unwrap().to_string_lossy().into()),
            launch_arguments: vec![],
            target: ExecutionTarget::Unknown,
            is_favorite: false,
            is_installed: true,
            legacy_ids: vec![],
            metadata: GameMetadata::default(),
        };
        let request = LaunchRequest {
            game_id: selected.id.clone(),
            launch_token: Uuid::new_v4(),
            arguments: vec![],
        };
        let mut invoked = false;
        let result = LauncherService::new()
            .launch_with_context(
                &selected,
                &request,
                |uri| {
                    invoked = uri == "steam://rungameid/123";
                    Ok(())
                },
                || Ok(()),
            )
            .unwrap();
        assert!(invoked);
        assert!(matches!(
            result,
            LaunchExecution::HandedOff(LaunchOutcome::ClientHandoff { .. })
        ));
    }

    #[test]
    fn missing_install_and_mismatched_identity_are_errors() {
        let mut selected = game(LaunchAction::Executable {
            path: "missing-game-file".into(),
        });
        selected.is_installed = false;
        let request = LaunchRequest {
            game_id: selected.id.clone(),
            launch_token: Uuid::new_v4(),
            arguments: vec![],
        };
        assert!(LauncherService::new()
            .launch(&selected, &request, |_| Ok(()))
            .is_err());
        selected.is_installed = true;
        assert!(LauncherService::new()
            .launch(&selected, &request, |_| Ok(()))
            .is_err());
        assert!(LauncherService::new()
            .launch(
                &selected,
                &LaunchRequest {
                    game_id: GameId::new(),
                    launch_token: Uuid::new_v4(),
                    arguments: vec![]
                },
                |_| Ok(())
            )
            .is_err());
    }

    #[test]
    fn direct_launch_returns_the_real_child_pid() {
        let executable = std::env::current_exe().unwrap();
        let mut selected = game(LaunchAction::Executable {
            path: executable.to_string_lossy().into_owned(),
        });
        selected.is_installed = true;
        selected.launch_arguments.clear();
        let request = LaunchRequest {
            game_id: selected.id.clone(),
            launch_token: Uuid::new_v4(),
            arguments: vec!["--list".into()],
        };
        let result = LauncherService::new()
            .launch(&selected, &request, |_| Ok(()))
            .unwrap();
        let LaunchExecution::Started { outcome, mut child } = result else {
            panic!("direct executable should produce a process identity");
        };
        let LaunchOutcome::Running { process, .. } = outcome else {
            panic!("direct executable should report a started process");
        };
        assert_eq!(process.pid, child.id());
        assert!(process.pid > 0);
        assert!(child.wait().unwrap().success());
    }

    #[test]
    fn direct_launch_rejects_invalid_arguments_before_spawning() {
        let executable = std::env::current_exe().unwrap();
        let mut selected = game(LaunchAction::Executable {
            path: executable.to_string_lossy().into_owned(),
        });
        selected.is_installed = true;
        let request = LaunchRequest {
            game_id: selected.id.clone(),
            launch_token: Uuid::new_v4(),
            arguments: vec!["bad\0argument".into()],
        };
        assert!(LauncherService::new()
            .launch(&selected, &request, |_| Ok(()))
            .is_err());
    }

    #[test]
    fn store_handoff_failure_is_not_reported_as_success() {
        let provider_game_id = ProviderGameId::new(ProviderId::Steam, "42");
        let selected = GameEntry {
            id: GameId::for_provider_game(&provider_game_id),
            provider_game_id,
            title: "Steam Game".into(),
            platform: PlatformId::Steam,
            launcher: Some("Steam".into()),
            launch_action: LaunchAction::StoreUri {
                uri: "steam://rungameid/42".into(),
            },
            install_directory: Some(std::env::current_dir().unwrap().to_string_lossy().into()),
            launch_arguments: vec![],
            target: ExecutionTarget::Unknown,
            is_favorite: false,
            is_installed: true,
            legacy_ids: vec![],
            metadata: GameMetadata::default(),
        };
        let request = LaunchRequest {
            game_id: selected.id.clone(),
            launch_token: Uuid::new_v4(),
            arguments: vec![],
        };
        let result = LauncherService::new().launch_with_context(
            &selected,
            &request,
            |_| Err("client unavailable".into()),
            || Ok(()),
        );
        assert!(result.is_err());
    }

    #[test]
    fn steam_launch_context_requires_a_normal_token_only_to_start_steam() {
        let medium = platform_windows::MEDIUM_INTEGRITY_RID;
        assert!(steam_launch_context_is_restricted(medium - 0x1000));
        assert!(!steam_launch_context_is_restricted(medium));
        assert!(!steam_launch_context_is_restricted(medium + 0x1000));
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn steam_launch_guard_matches_the_current_windows_token() {
        let current_integrity = platform_windows::current_process_integrity_rid().unwrap();
        assert_eq!(
            ensure_steam_launch_context().is_err(),
            steam_launch_context_is_restricted(current_integrity)
        );
    }

    #[test]
    fn xbox_rejects_invalid_or_mismatched_identity() {
        let mut selected = game(LaunchAction::XboxApp {
            aumid: "Package!Game&bad".into(),
        });
        selected.provider_game_id = ProviderGameId::new(ProviderId::Xbox, "Package!Game&bad");
        selected.launch_arguments.clear();
        let request = LaunchRequest {
            game_id: selected.id.clone(),
            launch_token: Uuid::new_v4(),
            arguments: vec![],
        };
        assert!(LauncherService::new()
            .launch_with_context(&selected, &request, |_| Ok(()), || Ok(()))
            .is_err());
        selected.launch_action = LaunchAction::XboxApp {
            aumid: "Package!Game".into(),
        };
        assert!(LauncherService::new()
            .launch_with_context(&selected, &request, |_| Ok(()), || Ok(()))
            .is_err());
    }

    #[test]
    fn riot_client_rejects_untrusted_launch_parameters() {
        let mut selected = game(LaunchAction::RiotClient {
            path: "RiotClientServices.exe".into(),
            product: "valorant --other".into(),
            patchline: "live".into(),
        });
        selected.provider_game_id = ProviderGameId::new(ProviderId::Riot, "valorant.live");
        selected.launch_arguments.clear();
        let request = LaunchRequest {
            game_id: selected.id.clone(),
            launch_token: Uuid::new_v4(),
            arguments: vec![],
        };
        assert!(LauncherService::new()
            .launch_with_context(&selected, &request, |_| Ok(()), || Ok(()))
            .is_err());
    }

    #[test]
    fn epic_and_heroic_handoffs_do_not_use_the_steam_context_guard() {
        for (provider, platform, uri) in [
            (
                ProviderId::Epic,
                PlatformId::Epic,
                "com.epicgames.launcher://apps/ns%3Acatalog%3AGame?action=launch&silent=true",
            ),
            (
                ProviderId::Heroic,
                PlatformId::Gog,
                "heroic://launch?appName=game&runner=gog",
            ),
        ] {
            let provider_game_id = ProviderGameId::new(provider, "game");
            let mut selected = game(LaunchAction::StoreUri { uri: uri.into() });
            selected.id = GameId::for_provider_game(&provider_game_id);
            selected.provider_game_id = provider_game_id;
            selected.platform = platform;
            selected.launcher = Some(provider.as_str().to_owned());
            selected.install_directory =
                Some(std::env::current_dir().unwrap().to_string_lossy().into());
            selected.launch_arguments.clear();
            let request = LaunchRequest {
                game_id: selected.id.clone(),
                launch_token: Uuid::new_v4(),
                arguments: vec![],
            };

            let result = LauncherService::new()
                .launch_with_context(
                    &selected,
                    &request,
                    |_| Ok(()),
                    || panic!("non-Steam launch should not query Steam token context"),
                )
                .unwrap();
            assert!(matches!(result, LaunchExecution::HandedOff(_)));
        }
    }
}
