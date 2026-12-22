use gcc_core::{
    GameEntry, GccError, LaunchAction, LaunchOutcome, LaunchRequest, ProcessIdentity, ProviderId,
    Result,
};
use gcc_game_mode::GameModeController;
use std::path::Path;
use std::process::{Child, Command};
use std::time::{Duration, Instant};

/// Lists running processes as `(pid, executable_name)` pairs, the same way on
/// every supported desktop OS. Used to confirm that a store client (Steam,
/// Epic, Heroic) actually started a game after GCC merely handed off a launch
/// request to it — a handoff on its own does not prove the game process ran.
pub fn enumerate_running_processes() -> Result<Vec<(u32, String)>> {
    #[cfg(target_os = "windows")]
    {
        platform_windows::ProcessFreezer::new().enumerate_running_processes()
    }
    #[cfg(target_os = "linux")]
    {
        platform_linux::enumerate_running_processes()
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Ok(vec![])
    }
}

/// Polls the running-process list until one of `candidate_exes` (matched
/// case-insensitively by file name) appears, or `timeout` elapses. Returns the
/// matched `(pid, executable_name)`. A store client can take a while to update,
/// show an anti-cheat splash, or otherwise delay the actual game process, so
/// this is a bounded wait rather than a single snapshot.
pub fn wait_for_candidate_process(
    candidate_exes: &[String],
    timeout: Duration,
) -> Option<(u32, String)> {
    if candidate_exes.is_empty() {
        return None;
    }
    let start = Instant::now();
    loop {
        if let Ok(running) = enumerate_running_processes() {
            if let Some(found) = running.into_iter().find(|(_, exe_name)| {
                candidate_exes
                    .iter()
                    .any(|candidate| candidate.eq_ignore_ascii_case(exe_name))
            }) {
                return Some(found);
            }
        }
        if start.elapsed() >= timeout {
            return None;
        }
        std::thread::sleep(Duration::from_millis(1500));
    }
}

/// True while a previously matched candidate pid is still present in the
/// running-process list. Used to detect when a store-launched game exits,
/// since (unlike a directly spawned `Child`) GCC holds no OS handle on it.
pub fn is_candidate_process_running(pid: u32) -> bool {
    enumerate_running_processes()
        .map(|running| running.iter().any(|(running_pid, _)| *running_pid == pid))
        .unwrap_or(false)
}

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
        ProviderId::Manual => false,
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
    fn wait_for_candidate_process_returns_none_without_candidates() {
        assert!(wait_for_candidate_process(&[], Duration::from_millis(50)).is_none());
    }

    #[test]
    fn wait_for_candidate_process_finds_our_own_running_process() {
        // Our own test binary is itself a running process, so a candidate list
        // built from `enumerate_running_processes()`'s report of our own pid
        // should resolve within the timeout instead of waiting it out.
        let running = enumerate_running_processes().expect("process list should be readable");
        let our_pid = std::process::id();
        let Some((_, our_exe_name)) = running.iter().find(|(pid, _)| *pid == our_pid) else {
            // Some sandboxed CI environments restrict process enumeration entirely;
            // skip rather than fail when we can't even see our own process.
            return;
        };
        let found =
            wait_for_candidate_process(&[our_exe_name.clone()], Duration::from_secs(5));
        assert_eq!(found.map(|(pid, _)| pid), Some(our_pid));
        assert!(is_candidate_process_running(our_pid));
    }

    #[test]
    fn wait_for_candidate_process_gives_up_after_the_timeout() {
        let start = Instant::now();
        let found = wait_for_candidate_process(
            &["definitely-not-a-real-executable-name.exe".to_owned()],
            Duration::from_millis(200),
        );
        assert!(found.is_none());
        assert!(start.elapsed() >= Duration::from_millis(200));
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
