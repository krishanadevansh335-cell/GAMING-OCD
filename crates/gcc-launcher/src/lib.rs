use gcc_core::{GameEntry, GccError, Result};
use gcc_game_mode::{ActiveGameModeSession, GameModeController};
use gcc_library::discover_game_executables;
use std::path::Path;
use std::time::Duration;

pub struct LauncherService {
    pub game_mode: GameModeController,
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

    /// Launches a scanned `GameEntry` (either via `steam://rungameid/...` URI or direct `.exe`),
    /// resolves the real running game PID and executable from its `install_directory`,
    /// freezes non-whitelisted background processes while keeping `keep_running` (Discord, Steam, etc.)
    /// alive, and arms the handoff-aware PID watcher to auto-resume on exit.
    pub fn launch(&mut self, game: &GameEntry) -> Result<(u32, Option<ActiveGameModeSession>)> {
        let exec = game.executable_path.as_ref().ok_or_else(|| {
            GccError::Launch(format!(
                "Executable path is not configured for game: {}",
                game.title
            ))
        })?;

        let candidate_exes = game
            .install_directory
            .as_deref()
            .map(|dir| discover_game_executables(Path::new(dir)))
            .unwrap_or_default();

        if exec.starts_with("steam://") {
            self.launch_steam_uri(exec, &game.title, candidate_exes)
        } else {
            self.launch_direct_exe(exec, &game.launch_arguments, &game.title, candidate_exes)
        }
    }

    fn launch_steam_uri(
        &mut self,
        uri: &str,
        title: &str,
        candidate_exes: Vec<String>,
    ) -> Result<(u32, Option<ActiveGameModeSession>)> {
        #[cfg(target_os = "windows")]
        {
            std::process::Command::new("cmd")
                .args(["/C", "start", "", uri])
                .spawn()
                .map_err(|e| GccError::Launch(format!("Failed to invoke Steam URI {}: {}", uri, e)))?;
        }

        #[cfg(not(target_os = "windows"))]
        {
            std::process::Command::new("xdg-open")
                .arg(uri)
                .spawn()
                .map_err(|e| GccError::Launch(format!("Failed to invoke Steam URI {}: {}", uri, e)))?;
        }

        // Wait up to 45s for Steam/anticheat to start a real game executable from install_directory
        if let Some((real_pid, real_exe)) = self
            .game_mode
            .wait_for_game_process(&candidate_exes, Duration::from_secs(45))
        {
            let session = self
                .game_mode
                .start_game_session(real_pid, &real_exe, candidate_exes)
                .ok();
            Ok((real_pid, session))
        } else {
            Err(GccError::Launch(format!(
                "Launched '{}' via Steam, but no game process appeared in install directory within 45s",
                title
            )))
        }
    }

    fn launch_direct_exe(
        &mut self,
        exec: &str,
        args: &[String],
        title: &str,
        candidate_exes: Vec<String>,
    ) -> Result<(u32, Option<ActiveGameModeSession>)> {
        let mut cmd = std::process::Command::new(exec);
        cmd.args(args);

        let child = cmd.spawn().map_err(|e| GccError::Launch(e.to_string()))?;
        let pid = child.id();

        let exe_name = Path::new(exec)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or(title);

        let session = self
            .game_mode
            .start_game_session(pid, exe_name, candidate_exes)
            .ok();

        Ok((pid, session))
    }
}
