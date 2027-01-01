use serde::{Deserialize, Serialize};
use std::{fmt, str::FromStr};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub enum PlatformId {
    Steam,
    Heroic,
    Epic,
    Gog,
    Ubisoft,
    BattleNet,
    Ea,
    Riot,
    Xbox,
    Amazon,
    Itch,
    Manual,
}

impl PlatformId {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Steam => "steam",
            Self::Heroic => "heroic",
            Self::Epic => "epic",
            Self::Gog => "gog",
            Self::Ubisoft => "ubisoft",
            Self::BattleNet => "battlenet",
            Self::Ea => "ea",
            Self::Riot => "riot",
            Self::Xbox => "xbox",
            Self::Amazon => "amazon",
            Self::Itch => "itch",
            Self::Manual => "manual",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderId {
    Steam,
    Epic,
    Heroic,
    Ubisoft,
    #[serde(rename = "battlenet")]
    BattleNet,
    Ea,
    Riot,
    Xbox,
    Amazon,
    Itch,
    Manual,
}

impl ProviderId {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Steam => "steam",
            Self::Epic => "epic",
            Self::Heroic => "heroic",
            Self::Ubisoft => "ubisoft",
            Self::BattleNet => "battlenet",
            Self::Ea => "ea",
            Self::Riot => "riot",
            Self::Xbox => "xbox",
            Self::Amazon => "amazon",
            Self::Itch => "itch",
            Self::Manual => "manual",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct GameId(Uuid);

impl GameId {
    pub fn new() -> Self {
        Self(Uuid::new_v4())
    }

    pub fn for_provider_game(provider_game: &ProviderGameId) -> Self {
        let key = format!(
            "gcc:{}:{}",
            provider_game.provider.as_str(),
            provider_game.external_id
        );
        Self(Uuid::new_v5(&Uuid::NAMESPACE_URL, key.as_bytes()))
    }

    pub fn from_uuid(id: Uuid) -> Self {
        Self(id)
    }

    pub fn as_uuid(&self) -> Uuid {
        self.0
    }
}

impl Default for GameId {
    fn default() -> Self {
        Self::new()
    }
}

impl fmt::Display for GameId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        self.0.fmt(f)
    }
}

impl FromStr for GameId {
    type Err = uuid::Error;

    fn from_str(value: &str) -> std::result::Result<Self, Self::Err> {
        Uuid::parse_str(value).map(Self)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct ProviderGameId {
    pub provider: ProviderId,
    pub external_id: String,
}

impl ProviderGameId {
    pub fn new(provider: ProviderId, external_id: impl Into<String>) -> Self {
        Self {
            provider,
            external_id: external_id.into(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum LaunchAction {
    Executable {
        path: String,
    },
    StoreUri {
        uri: String,
    },
    RiotClient {
        path: String,
        product: String,
        patchline: String,
    },
    XboxApp {
        aumid: String,
    },
    Unsupported {
        reason: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub enum ExecutionTarget {
    NativeWindows,
    NativeLinux,
    Proton(String),
    Wine(String),
    Unknown,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct GameMetadata {
    pub description: Option<String>,
    pub developer: Option<String>,
    pub publisher: Option<String>,
    pub release_date: Option<String>,
    #[serde(default)]
    pub genres: Vec<String>,
    pub cover_art: Option<String>,
    #[serde(default)]
    pub cover_is_custom: bool,
    pub background_art: Option<String>,
    pub icon_art: Option<String>,
    pub source: Option<String>,
    pub source_url: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameEntry {
    pub id: GameId,
    pub provider_game_id: ProviderGameId,
    pub title: String,
    pub platform: PlatformId,
    #[serde(default)]
    pub launcher: Option<String>,
    pub launch_action: LaunchAction,
    pub install_directory: Option<String>,
    pub launch_arguments: Vec<String>,
    pub target: ExecutionTarget,
    pub is_favorite: bool,
    pub is_installed: bool,
    #[serde(default)]
    pub legacy_ids: Vec<String>,
    #[serde(default)]
    pub metadata: GameMetadata,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderCapabilities {
    pub discover_installed: bool,
    #[serde(default)]
    pub discover_owned: bool,
    pub launch: bool,
    pub import_manual_game: bool,
    pub metadata: bool,
    pub install: bool,
    pub update: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderScanError {
    pub provider: ProviderId,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProviderReport {
    pub provider: ProviderId,
    pub capabilities: ProviderCapabilities,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LibraryScanResult {
    pub games: Vec<GameEntry>,
    pub provider_capabilities: Vec<ProviderReport>,
    /// Providers whose scans completed, including providers with no installed games.
    /// Only these providers may have their stored installation state reconciled.
    pub scanned_providers: Vec<ProviderId>,
    pub provider_errors: Vec<ProviderScanError>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LaunchRequest {
    pub game_id: GameId,
    pub launch_token: Uuid,
    #[serde(default)]
    pub arguments: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProcessIdentity {
    pub pid: u32,
    pub launch_token: Uuid,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum LaunchOutcome {
    Requested {
        game_id: GameId,
        launch_token: Uuid,
    },
    ClientHandoff {
        game_id: GameId,
        game_title: String,
        provider: ProviderId,
    },
    Running {
        game_id: GameId,
        game_title: String,
        process: ProcessIdentity,
        session_id: Uuid,
        #[serde(default)]
        tracking_error: Option<String>,
    },
    Exited {
        game_id: GameId,
        game_title: String,
        process: ProcessIdentity,
        exit_code: Option<i32>,
        playtime_seconds: u64,
        #[serde(default)]
        tracking_error: Option<String>,
    },
    Failed {
        game_id: GameId,
        game_title: Option<String>,
        reason: String,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum GameSessionStatus {
    Requested,
    ClientHandoff,
    Running,
    Exited,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameSessionRecord {
    pub id: Uuid,
    pub game_id: GameId,
    pub status: GameSessionStatus,
    pub started_at: String,
    pub ended_at: Option<String>,
    pub playtime_seconds: u64,
    pub process_pid: Option<u32>,
    pub details: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CompatibilityRecord {
    pub game_id: GameId,
    pub platform: String,
    pub status: String,
    pub source: String,
    pub source_url: Option<String>,
    pub checked_at: String,
}

#[derive(Debug, thiserror::Error)]
pub enum GccError {
    #[error("Platform error: {0}")]
    Platform(String),
    #[error("Library scan failed: {0}")]
    LibraryScan(String),
    #[error("Game launch failed: {0}")]
    Launch(String),
    #[error("IO failure: {0}")]
    Io(#[from] std::io::Error),
    #[error("Serialization failure: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("Database failure: {0}")]
    Database(String),
}

pub type Result<T> = std::result::Result<T, GccError>;

#[cfg(test)]
mod identity_tests {
    use super::*;

    #[test]
    fn provider_game_identity_has_a_stable_gcc_id() {
        let provider_game = ProviderGameId::new(ProviderId::Steam, "1172470");
        assert_eq!(
            GameId::for_provider_game(&provider_game),
            GameId::for_provider_game(&provider_game)
        );
        assert_ne!(
            GameId::for_provider_game(&provider_game),
            GameId::for_provider_game(&ProviderGameId::new(ProviderId::Heroic, "1172470"))
        );
    }

    #[test]
    fn launch_actions_keep_store_handoffs_separate_from_executables() {
        let action = LaunchAction::StoreUri {
            uri: "steam://rungameid/1172470".into(),
        };
        let json = serde_json::to_string(&action).unwrap();
        assert_eq!(serde_json::from_str::<LaunchAction>(&json).unwrap(), action);
    }
}
