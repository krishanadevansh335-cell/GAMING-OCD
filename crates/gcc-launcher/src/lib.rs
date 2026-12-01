use gcc_core::{GameEntry, GccError, Result};
use gcc_game_mode::{ActiveGameModeSession, GameModeController};
use std::path::Path;

pub struct LauncherService {
    game_mode: GameModeController,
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

    /// Spawns the game process, automatically detects the executable name,
    /// applies Game Mode background process suspension, and sets up
    /// the zero-touch auto-resume watcher on the game PID.
    pub fn launch(&mut self, game: &GameEntry) -> Result<(u32, Option<ActiveGameModeSession>)> {
        if let Some(ref exec) = game.executable_path {
            let mut cmd = std::process::Command::new(exec);
            cmd.args(&game.launch_arguments);

            let child = cmd.spawn().map_err(|e| GccError::Launch(e.to_string()))?;
            let pid = child.id();

            // Extract pure executable filename (e.g., "Cyberpunk2077.exe")
            let exe_name = Path::new(exec)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(&game.title);

            // Trigger Milestone 1 Game-Aware Automation
            let session = self.game_mode.start_game_session(pid, exe_name).ok();

            Ok((pid, session))
        } else {
            Err(GccError::Launch(format!(
                "Executable path is not configured for game: {}",
                game.title
            )))
        }
    }
}
