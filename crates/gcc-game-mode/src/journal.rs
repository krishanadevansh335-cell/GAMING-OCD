use gcc_core::Result;
use platform_windows::{PowerSource, ProcessPriorityLevel};
use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;

pub const JOURNAL_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SessionState {
    Idle,
    Preparing,
    Running,
    Recovering,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OperationRecord {
    pub operation: String,
    pub status: String, // "applied" | "partially_applied" | "unsupported" | "skipped" | "failed"
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionJournal {
    pub schema_version: u32,
    pub session_id: String,
    pub state: SessionState,
    pub owner: String,
    pub owner_pid: u32,
    pub owner_creation_time: Option<u64>,
    pub game_id: String,
    pub game_exe: String,
    pub game_pid: u32,
    pub game_creation_time: Option<u64>,
    pub start_time_epoch_secs: u64,
    pub power_source: PowerSource,
    pub prior_power_scheme_guid: Option<String>,
    pub applied_power_scheme_guid: Option<String>,
    pub prior_priority_class: Option<u32>,
    pub requested_priority: ProcessPriorityLevel,
    pub suspended_pids: Vec<u32>,
    pub operations: Vec<OperationRecord>,
}

impl SessionJournal {
    pub fn journal_dir() -> PathBuf {
        let base = if let Ok(appdata) = std::env::var("LOCALAPPDATA") {
            PathBuf::from(appdata)
        } else {
            std::env::temp_dir()
        };
        base.join("gaming-ocd")
    }

    pub fn journal_path() -> PathBuf {
        Self::journal_dir().join("session_journal.json")
    }

    /// Atomically writes the journal to disk (`write tmp -> sync_all -> rename`)
    /// so a crash mid-write never leaves a half-written JSON file.
    pub fn write_atomic(&self) -> Result<()> {
        let dir = Self::journal_dir();
        fs::create_dir_all(&dir)?;
        let target = Self::journal_path();
        let tmp = dir.join("session_journal.json.tmp");

        let payload = serde_json::to_vec_pretty(self)?;
        {
            let mut file = OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .open(&tmp)?;
            file.write_all(&payload)?;
            file.sync_all()?;
        }
        fs::rename(&tmp, &target)?;
        Ok(())
    }

    pub fn read_existing() -> Result<Option<Self>> {
        let path = Self::journal_path();
        if !path.exists() {
            return Ok(None);
        }
        let raw = fs::read_to_string(&path)?;
        let journal: SessionJournal = serde_json::from_str(&raw)?;
        Ok(Some(journal))
    }

    pub fn remove() {
        let _ = fs::remove_file(Self::journal_path());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn journal_serialization_roundtrip() {
        let j = SessionJournal {
            schema_version: JOURNAL_SCHEMA_VERSION,
            session_id: "sess-1".into(),
            state: SessionState::Running,
            owner: "tauri".into(),
            owner_pid: 100,
            owner_creation_time: Some(999),
            game_id: "steam_1172470".into(),
            game_exe: "r5apex_dx12.exe".into(),
            game_pid: 200,
            game_creation_time: Some(12345),
            start_time_epoch_secs: 1700000000,
            power_source: PowerSource::Ac,
            prior_power_scheme_guid: Some("381b4222-f694-41f0-9685-ff5bb260df2e".into()),
            applied_power_scheme_guid: Some("8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c".into()),
            prior_priority_class: Some(0x20),
            requested_priority: ProcessPriorityLevel::Normal,
            suspended_pids: vec![300, 301],
            operations: vec![OperationRecord {
                operation: "power_plan".into(),
                status: "applied".into(),
                detail: "Switched to High Performance on AC".into(),
            }],
        };

        let json = serde_json::to_string(&j).unwrap();
        let parsed: SessionJournal = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.schema_version, JOURNAL_SCHEMA_VERSION);
        assert_eq!(parsed.state, SessionState::Running);
        assert_eq!(parsed.game_creation_time, Some(12345));
    }
}
