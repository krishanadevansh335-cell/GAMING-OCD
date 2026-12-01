use gcc_core::Result;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameModeConfig {
    /// Persistent user-editable list of executables that are ALWAYS kept running
    /// during Game Mode (e.g. voice chat, game storefronts, overlay helpers).
    pub keep_running: Vec<String>,
}

impl Default for GameModeConfig {
    fn default() -> Self {
        Self {
            keep_running: vec![
                // Voice & communication
                "discord.exe".into(),
                "discordptb.exe".into(),
                "discordcanary.exe".into(),
                "discordsystemhelper.exe".into(),
                "mumble.exe".into(),
                "teamspeak3.exe".into(),
                // Storefronts & overlays needed during gameplay
                "steam.exe".into(),
                "steamservice.exe".into(),
                "steamwebhelper.exe".into(),
                "gameoverlayui.exe".into(),
            ],
        }
    }
}

impl GameModeConfig {
    pub fn config_path() -> PathBuf {
        let base = if let Ok(appdata) = std::env::var("LOCALAPPDATA") {
            PathBuf::from(appdata)
        } else {
            std::env::temp_dir()
        };
        base.join("gaming-ocd").join("config.json")
    }

    /// Loads `%LOCALAPPDATA%\gaming-ocd\config.json`, or creates it with sensible
    /// defaults (including Discord & Steam) if it does not yet exist.
    pub fn load_or_create() -> Result<Self> {
        let path = Self::config_path();
        if path.exists() {
            let content = fs::read_to_string(&path)?;
            let config: GameModeConfig = serde_json::from_str(&content)?;
            return Ok(config);
        }

        let default_cfg = Self::default();
        default_cfg.save()?;
        Ok(default_cfg)
    }

    pub fn save(&self) -> Result<()> {
        let path = Self::config_path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let json = serde_json::to_string_pretty(self)?;
        fs::write(path, json)?;
        Ok(())
    }
}
