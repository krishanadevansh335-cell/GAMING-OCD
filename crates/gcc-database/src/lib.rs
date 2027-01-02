use gcc_core::{
    CompatibilityRecord, ExecutionTarget, GameEntry, GameId, GameSessionRecord, GameSessionStatus,
    GccError, LaunchAction, LibraryScanResult, PlatformId, ProviderGameId, ProviderId,
    ProviderScanError, Result,
};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use std::collections::HashSet;
use std::path::Path;

const CURRENT_SCHEMA_VERSION: i64 = 8;

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MusicActivityRecord {
    pub provider: String,
    pub track_id: String,
    pub track_json: String,
    pub favorite: bool,
    pub play_count: i64,
    pub last_played: Option<String>,
}

#[cfg(test)]
mod music_activity_tests {
    use super::*;

    #[test]
    fn activity_preserves_favorites_and_counts_plays() {
        let db = LocalDatabase::open_in_memory().unwrap();
        db.record_music_activity("local", "a", "{}", false, Some(true))
            .unwrap();
        db.record_music_activity("local", "a", "{}", true, None)
            .unwrap();
        db.record_music_activity("local", "a", "{}", true, None)
            .unwrap();
        let records = db.list_music_activity().unwrap();
        assert_eq!(records.len(), 1);
        assert!(records[0].favorite);
        assert_eq!(records[0].play_count, 2);
        assert!(records[0].last_played.is_some());
    }
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MusicFolderRecord {
    pub id: i64,
    pub path: String,
    pub added_at: String,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct LocalMusicTrackRecord {
    pub id: String,
    pub folder_id: i64,
    pub file_path: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: Option<i64>,
    pub format: String,
    pub modified_at: i64,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MusicPlaylistItemRecord {
    pub playlist_id: i64,
    pub position: i64,
    pub provider: String,
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: Option<i64>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct MusicPlaylistRecord {
    pub id: i64,
    pub name: String,
    pub provider: String,
    pub created_at: String,
    pub items: Vec<MusicPlaylistItemRecord>,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct GameCollection {
    pub id: i64,
    pub name: String,
    pub game_ids: Vec<String>,
}

/// SQLite is the source of truth for GCC-owned game state. Provider IDs remain
/// separate so a game can have multiple store identities without conflating them.
pub struct LocalDatabase {
    connection: Connection,
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(default)]
pub struct GameProfile {
    pub power_preset_id: Option<String>,
    pub apply_power_on_launch: bool,
    pub hud_corner: String,
    pub hud_scale: u8,
    pub recording_quality: String,
    pub recording_microphone: bool,
    pub launch_arguments: Vec<String>,
}

impl Default for GameProfile {
    fn default() -> Self {
        Self {
            power_preset_id: None,
            apply_power_on_launch: false,
            hud_corner: "top-right".into(),
            hud_scale: 100,
            recording_quality: "high".into(),
            recording_microphone: true,
            launch_arguments: Vec::new(),
        }
    }
}

impl GameProfile {
    pub fn validate(&self) -> Result<()> {
        if !matches!(
            self.hud_corner.as_str(),
            "top-left" | "top-right" | "bottom-left" | "bottom-right"
        ) || !matches!(self.hud_scale, 75 | 100 | 125 | 150)
            || !matches!(
                self.recording_quality.as_str(),
                "balanced" | "high" | "ultra"
            )
            || self.launch_arguments.len() > 128
            || self
                .launch_arguments
                .iter()
                .any(|arg| arg.len() > 4096 || arg.contains('\0'))
            || self.launch_arguments.iter().map(String::len).sum::<usize>() > 32 * 1024
        {
            return Err(GccError::Database("Invalid game profile settings.".into()));
        }
        Ok(())
    }
}

impl LocalDatabase {
    pub fn string_preference(&self, key: &str) -> Result<Option<String>> {
        let value: Option<String> = self
            .connection
            .query_row(
                "SELECT value_json FROM preferences WHERE key = ?1",
                [key],
                |row| row.get(0),
            )
            .optional()
            .map_err(database_error)?;
        value
            .map(|json| serde_json::from_str(&json).map_err(GccError::from))
            .transpose()
    }

    pub fn set_string_preference(&self, key: &str, value: &str) -> Result<()> {
        let json = serde_json::to_string(value).map_err(GccError::from)?;
        self.connection.execute(
            "INSERT INTO preferences(key,value_json) VALUES (?1,?2) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json",
            params![key, json],
        ).map_err(database_error)?;
        Ok(())
    }
    /// Relink a manually imported executable without changing the game ID or its history.
    pub fn relink_manual_game(&mut self, id: &GameId, replacement: &GameEntry) -> Result<()> {
        if replacement.provider_game_id.provider != ProviderId::Manual {
            return Err(GccError::Database(
                "Only manual games can be relinked.".into(),
            ));
        }
        let tx = self.connection.transaction().map_err(database_error)?;
        let row = find_game_row(&tx, id)?;
        let platform: Option<String> = tx.query_row(
            "SELECT platform_id FROM external_game_ids WHERE game_id=?1 AND provider_id='manual'",
            [row], |r| r.get(0),
        ).optional().map_err(database_error)?;
        let Some(platform) = platform else {
            return Err(GccError::Database(
                "Only manual games can be relinked.".into(),
            ));
        };
        let LaunchAction::Executable { path } = &replacement.launch_action else {
            return Err(GccError::Database("A game executable is required.".into()));
        };
        let collision: bool = tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM external_game_ids WHERE provider_id='manual' AND external_id=?1 AND game_id<>?2)",
            params![replacement.provider_game_id.external_id, row], |r| r.get(0),
        ).map_err(database_error)?;
        if collision {
            return Err(GccError::Database(
                "That executable is already in the library.".into(),
            ));
        }
        tx.execute(
            "UPDATE external_game_ids SET external_id=?1 WHERE game_id=?2 AND provider_id='manual'",
            params![replacement.provider_game_id.external_id, row],
        )
        .map_err(database_error)?;
        tx.execute("UPDATE installations SET install_directory=?1, executable_path=?2, installed=1 WHERE game_id=?3 AND platform_id=?4",
            params![replacement.install_directory, path, row, platform]).map_err(database_error)?;
        tx.execute(
            "UPDATE launch_configs SET launch_action_json=?1 WHERE game_id=?2 AND platform_id=?3",
            params![
                serde_json::to_string(&replacement.launch_action).map_err(GccError::from)?,
                row,
                platform
            ],
        )
        .map_err(database_error)?;
        tx.commit().map_err(database_error)
    }
    /// Claim a running session only if its recorded owner has not changed.
    pub fn claim_running_session(
        &self,
        session: &GameSessionRecord,
        previous_details: &serde_json::Value,
    ) -> Result<bool> {
        let changed = self.connection.execute(
            "UPDATE session_records SET details_json = ?1 WHERE id = ?2 AND status = 'running' AND details_json = ?3",
            params![session.details.to_string(), session.id.to_string(), previous_details.to_string()],
        ).map_err(database_error)?;
        Ok(changed == 1)
    }
    #[cfg(test)]
    fn new() -> Self {
        Self::open_in_memory().expect("in-memory GCC database should initialize")
    }

    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let connection = Connection::open(path).map_err(database_error)?;
        Self::initialize(connection)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self> {
        let connection = Connection::open_in_memory().map_err(database_error)?;
        Self::initialize(connection)
    }

    fn initialize(mut connection: Connection) -> Result<Self> {
        connection
            .execute_batch(
                "PRAGMA foreign_keys = ON;
                 PRAGMA journal_mode = WAL;
                 CREATE TABLE IF NOT EXISTS schema_migrations (
                     version INTEGER PRIMARY KEY,
                     applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                 );",
            )
            .map_err(database_error)?;
        let mut version = connection
            .query_row(
                "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
                [],
                |row| row.get::<_, i64>(0),
            )
            .map_err(database_error)?;

        let has_legacy_games_table = connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'games')",
                [],
                |row| row.get::<_, bool>(0),
            )
            .map_err(database_error)?;

        if version == 0 && has_legacy_games_table {
            connection
                .execute("INSERT INTO schema_migrations(version) VALUES (1)", [])
                .map_err(database_error)?;
            version = 1;
        }

        if version == 0 {
            let transaction = connection.transaction().map_err(database_error)?;
            transaction
                .execute_batch(
                    "CREATE TABLE platforms (
                         id TEXT PRIMARY KEY,
                         display_name TEXT NOT NULL
                     );
                     CREATE TABLE games (
                         id INTEGER PRIMARY KEY,
                         title TEXT NOT NULL,
                         is_favorite INTEGER NOT NULL DEFAULT 0,
                         banner_image TEXT,
                         created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                         updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                     );
                     CREATE TABLE external_game_ids (
                         game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
                         platform_id TEXT NOT NULL REFERENCES platforms(id),
                         external_id TEXT NOT NULL,
                         PRIMARY KEY (platform_id, external_id),
                         UNIQUE (game_id, platform_id)
                     );
                     CREATE TABLE installations (
                         game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
                         platform_id TEXT NOT NULL REFERENCES platforms(id),
                         install_directory TEXT,
                         executable_path TEXT,
                         PRIMARY KEY (game_id, platform_id)
                     );
                     CREATE TABLE launch_configs (
                         game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
                         platform_id TEXT NOT NULL REFERENCES platforms(id),
                         launcher TEXT,
                         launch_arguments TEXT NOT NULL DEFAULT '[]',
                         execution_target TEXT NOT NULL,
                         PRIMARY KEY (game_id, platform_id)
                     );
                     CREATE TABLE game_profiles (
                         game_id INTEGER PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
                         settings_json TEXT NOT NULL DEFAULT '{}'
                     );
                     CREATE TABLE preferences (
                         key TEXT PRIMARY KEY,
                         value_json TEXT NOT NULL
                     );
                     CREATE TABLE sessions (
                         id INTEGER PRIMARY KEY,
                         game_id INTEGER REFERENCES games(id) ON DELETE SET NULL,
                         started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                         ended_at TEXT,
                         details_json TEXT NOT NULL DEFAULT '{}'
                     );
                     CREATE TABLE performance_samples (
                         id INTEGER PRIMARY KEY,
                         session_id INTEGER REFERENCES sessions(id) ON DELETE CASCADE,
                         sampled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                         metrics_json TEXT NOT NULL
                     );
                     CREATE TABLE integration_status (
                         integration_id TEXT PRIMARY KEY,
                         available INTEGER NOT NULL DEFAULT 0,
                         status_json TEXT NOT NULL DEFAULT '{}',
                         checked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                     );
                     INSERT INTO schema_migrations(version) VALUES (1);",
                )
                .map_err(database_error)?;
            transaction.commit().map_err(database_error)?;
            version = 1;
        }

        if version < 2 {
            let transaction = connection.transaction().map_err(database_error)?;
            add_column(&transaction, "games", "created_at", "created_at TEXT")?;
            add_column(&transaction, "games", "updated_at", "updated_at TEXT")?;
            add_column(&transaction, "games", "gcc_id", "gcc_id TEXT")?;
            add_column(
                &transaction,
                "games",
                "metadata_json",
                "metadata_json TEXT NOT NULL DEFAULT '{}'",
            )?;
            add_column(
                &transaction,
                "external_game_ids",
                "provider_id",
                "provider_id TEXT NOT NULL DEFAULT 'legacy'",
            )?;
            add_column(
                &transaction,
                "installations",
                "installed",
                "installed INTEGER NOT NULL DEFAULT 1",
            )?;
            add_column(
                &transaction,
                "launch_configs",
                "launch_action_json",
                "launch_action_json TEXT NOT NULL DEFAULT ''",
            )?;

            let legacy_ids = migrate_legacy_provider_ids(&transaction)?;
            backfill_gcc_ids(&transaction)?;
            transaction
                .execute_batch(
                    "CREATE UNIQUE INDEX IF NOT EXISTS games_gcc_id_unique ON games(gcc_id);
                     CREATE UNIQUE INDEX IF NOT EXISTS external_provider_identity_unique
                         ON external_game_ids(provider_id, external_id);
                     CREATE TABLE IF NOT EXISTS artwork_cache (
                         id INTEGER PRIMARY KEY,
                         game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
                         artwork_kind TEXT NOT NULL,
                         source TEXT NOT NULL,
                         source_url TEXT,
                         local_path TEXT,
                         attribution TEXT,
                         updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                         UNIQUE(game_id, artwork_kind, source)
                     );
                     CREATE TABLE IF NOT EXISTS session_records (
                         id TEXT PRIMARY KEY,
                         game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
                         started_at TEXT NOT NULL,
                         ended_at TEXT,
                         playtime_seconds INTEGER NOT NULL DEFAULT 0,
                         process_pid INTEGER,
                         details_json TEXT NOT NULL DEFAULT '{}'
                     );
                     CREATE TABLE IF NOT EXISTS compatibility_records (
                         game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
                         target_platform TEXT NOT NULL,
                         status TEXT NOT NULL,
                         source TEXT NOT NULL,
                         source_url TEXT,
                         checked_at TEXT NOT NULL,
                         details_json TEXT NOT NULL DEFAULT '{}',
                         PRIMARY KEY(game_id, target_platform, source)
                     );
                     CREATE TABLE IF NOT EXISTS legacy_game_ids (
                         legacy_id TEXT PRIMARY KEY,
                         gcc_id TEXT NOT NULL REFERENCES games(gcc_id) ON DELETE CASCADE
                     );
                     INSERT INTO schema_migrations(version) VALUES (2);",
                )
                .map_err(database_error)?;
            for (game_row, legacy_id) in legacy_ids {
                let gcc_id = transaction
                    .query_row(
                        "SELECT gcc_id FROM games WHERE id = ?1",
                        [game_row],
                        |row| row.get::<_, String>(0),
                    )
                    .map_err(database_error)?;
                transaction
                    .execute(
                        "INSERT OR IGNORE INTO legacy_game_ids(legacy_id, gcc_id) VALUES (?1, ?2)",
                        params![legacy_id, gcc_id],
                    )
                    .map_err(database_error)?;
            }
            transaction.commit().map_err(database_error)?;
            version = 2;
        }

        if version < 3 {
            let transaction = connection.transaction().map_err(database_error)?;
            add_column(
                &transaction,
                "session_records",
                "status",
                "status TEXT NOT NULL DEFAULT 'exited'",
            )?;
            transaction
                .execute_batch(
                    "CREATE TABLE IF NOT EXISTS provider_scan_state (
                         provider_id TEXT PRIMARY KEY,
                         last_success_at TEXT,
                         last_error TEXT,
                         updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                     );
                     CREATE INDEX IF NOT EXISTS session_records_game_started_idx
                         ON session_records(game_id, started_at DESC);
                     INSERT INTO schema_migrations(version) VALUES (3);",
                )
                .map_err(database_error)?;
            transaction.commit().map_err(database_error)?;
            version = 3;
        }

        if version < 4 {
            let transaction = connection.transaction().map_err(database_error)?;
            transaction
                .execute_batch(
                    "CREATE TABLE IF NOT EXISTS performance_benchmarks (
                    session_id TEXT PRIMARY KEY REFERENCES session_records(id) ON DELETE CASCADE,
                    metrics_json TEXT NOT NULL,
                    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                 );
                 INSERT INTO schema_migrations(version) VALUES (4);",
                )
                .map_err(database_error)?;
            transaction.commit().map_err(database_error)?;
            version = 4;
        }

        if version < 5 {
            let transaction = connection.transaction().map_err(database_error)?;
            transaction.execute_batch(
                "CREATE TABLE game_collections (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL COLLATE NOCASE UNIQUE
                 );
                 CREATE TABLE collection_games (
                    collection_id INTEGER NOT NULL REFERENCES game_collections(id) ON DELETE CASCADE,
                    gcc_id TEXT NOT NULL REFERENCES games(gcc_id) ON DELETE CASCADE,
                    PRIMARY KEY(collection_id, gcc_id)
                 );
                 INSERT INTO schema_migrations(version) VALUES (5);"
            ).map_err(database_error)?;
            transaction.commit().map_err(database_error)?;
            version = 5;
        }

        if version < 6 {
            let transaction = connection.transaction().map_err(database_error)?;
            transaction
                .execute_batch(
                    "CREATE TABLE IF NOT EXISTS music_folders (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        path TEXT NOT NULL UNIQUE,
                        added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                    );
                    CREATE TABLE IF NOT EXISTS music_local_tracks (
                        id TEXT PRIMARY KEY,
                        folder_id INTEGER NOT NULL REFERENCES music_folders(id) ON DELETE CASCADE,
                        file_path TEXT NOT NULL UNIQUE,
                        title TEXT NOT NULL,
                        artist TEXT NOT NULL,
                        album TEXT NOT NULL,
                        duration_ms INTEGER,
                        format TEXT NOT NULL,
                        modified_at INTEGER NOT NULL
                    );
                    CREATE TABLE IF NOT EXISTS music_playlists (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        name TEXT NOT NULL COLLATE NOCASE UNIQUE,
                        provider TEXT NOT NULL DEFAULT 'local',
                        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
                    );
                    CREATE TABLE IF NOT EXISTS music_playlist_items (
                        playlist_id INTEGER NOT NULL REFERENCES music_playlists(id) ON DELETE CASCADE,
                        position INTEGER NOT NULL,
                        provider TEXT NOT NULL,
                        track_id TEXT NOT NULL,
                        title TEXT NOT NULL,
                        artist TEXT NOT NULL,
                        album TEXT NOT NULL,
                        duration_ms INTEGER,
                        PRIMARY KEY(playlist_id, position)
                    );
                    INSERT INTO schema_migrations(version) VALUES (6);",
                )
                .map_err(database_error)?;
            transaction.commit().map_err(database_error)?;
            version = 6;
        }

        if version < 7 {
            let transaction = connection.transaction().map_err(database_error)?;
            transaction
                .execute_batch(
                    "CREATE TABLE game_artwork_overrides (
                    gcc_id TEXT NOT NULL REFERENCES games(gcc_id) ON DELETE CASCADE,
                    kind TEXT NOT NULL CHECK(kind IN ('cover', 'background')),
                    reference TEXT NOT NULL,
                    PRIMARY KEY(gcc_id, kind)
                 );
                 CREATE TABLE hidden_games (
                    gcc_id TEXT PRIMARY KEY REFERENCES games(gcc_id) ON DELETE CASCADE
                 );
                 INSERT INTO schema_migrations(version) VALUES (7);",
                )
                .map_err(database_error)?;
            transaction.commit().map_err(database_error)?;
            version = 7;
        }

        if version < 8 {
            let transaction = connection.transaction().map_err(database_error)?;
            transaction
                .execute_batch(
                    "CREATE TABLE music_activity (
                    provider TEXT NOT NULL, track_id TEXT NOT NULL, track_json TEXT NOT NULL,
                    favorite INTEGER NOT NULL DEFAULT 0, play_count INTEGER NOT NULL DEFAULT 0,
                    last_played TEXT, PRIMARY KEY(provider, track_id)
                 );
                 INSERT INTO schema_migrations(version) VALUES (8);",
                )
                .map_err(database_error)?;
            transaction.commit().map_err(database_error)?;
            version = 8;
        }

        if version != CURRENT_SCHEMA_VERSION {
            return Err(GccError::Database(format!(
                "Unsupported database schema version {version}; expected {CURRENT_SCHEMA_VERSION}"
            )));
        }
        Ok(Self { connection })
    }

    pub fn record_music_activity(
        &self,
        provider: &str,
        id: &str,
        track_json: &str,
        played: bool,
        favorite: Option<bool>,
    ) -> Result<()> {
        self.connection.execute(
            "INSERT INTO music_activity(provider, track_id, track_json, favorite, play_count, last_played)
             VALUES (?1, ?2, ?3, COALESCE(?4, 0), ?5, CASE WHEN ?5 = 1 THEN CURRENT_TIMESTAMP END)
             ON CONFLICT(provider, track_id) DO UPDATE SET
               track_json = excluded.track_json,
               favorite = COALESCE(?4, music_activity.favorite),
               play_count = music_activity.play_count + ?5,
               last_played = CASE WHEN ?5 = 1 THEN CURRENT_TIMESTAMP ELSE music_activity.last_played END",
            params![provider, id, track_json, favorite.map(i64::from), i64::from(played)],
        ).map_err(database_error)?;
        Ok(())
    }

    pub fn list_music_activity(&self) -> Result<Vec<MusicActivityRecord>> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT provider, track_id, track_json, favorite, play_count, last_played
             FROM music_activity ORDER BY last_played DESC LIMIT 10000",
            )
            .map_err(database_error)?;
        let rows = statement
            .query_map([], |row| {
                Ok(MusicActivityRecord {
                    provider: row.get(0)?,
                    track_id: row.get(1)?,
                    track_json: row.get(2)?,
                    favorite: row.get::<_, i64>(3)? != 0,
                    play_count: row.get(4)?,
                    last_played: row.get(5)?,
                })
            })
            .map_err(database_error)?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(database_error)
    }

    pub fn list_music_folders(&self) -> Result<Vec<MusicFolderRecord>> {
        let mut statement = self
            .connection
            .prepare("SELECT id, path, added_at FROM music_folders ORDER BY id ASC")
            .map_err(database_error)?;
        let rows = statement
            .query_map([], |row| {
                Ok(MusicFolderRecord {
                    id: row.get(0)?,
                    path: row.get(1)?,
                    added_at: row.get(2)?,
                })
            })
            .map_err(database_error)?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(database_error)
    }

    pub fn add_music_folder(&self, path: &str) -> Result<MusicFolderRecord> {
        let trimmed = path.trim();
        if trimmed.is_empty() {
            return Err(GccError::Database(
                "Music folder path cannot be empty.".into(),
            ));
        }
        self.connection
            .execute(
                "INSERT INTO music_folders(path) VALUES (?1) ON CONFLICT(path) DO NOTHING",
                params![trimmed],
            )
            .map_err(database_error)?;
        self.connection
            .query_row(
                "SELECT id, path, added_at FROM music_folders WHERE path = ?1",
                params![trimmed],
                |row| {
                    Ok(MusicFolderRecord {
                        id: row.get(0)?,
                        path: row.get(1)?,
                        added_at: row.get(2)?,
                    })
                },
            )
            .map_err(database_error)
    }

    pub fn remove_music_folder(&self, folder_id: i64) -> Result<()> {
        self.connection
            .execute(
                "DELETE FROM music_folders WHERE id = ?1",
                params![folder_id],
            )
            .map_err(database_error)?;
        Ok(())
    }

    pub fn replace_folder_tracks(
        &mut self,
        folder_id: i64,
        tracks: &[LocalMusicTrackRecord],
    ) -> Result<()> {
        let tx = self.connection.transaction().map_err(database_error)?;
        tx.execute(
            "DELETE FROM music_local_tracks WHERE folder_id = ?1",
            params![folder_id],
        )
        .map_err(database_error)?;
        {
            let mut stmt = tx
                .prepare(
                    "INSERT INTO music_local_tracks
                     (id, folder_id, file_path, title, artist, album, duration_ms, format, modified_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                )
                .map_err(database_error)?;
            for track in tracks {
                stmt.execute(params![
                    track.id,
                    folder_id,
                    track.file_path,
                    track.title,
                    track.artist,
                    track.album,
                    track.duration_ms,
                    track.format,
                    track.modified_at
                ])
                .map_err(database_error)?;
            }
        }
        tx.commit().map_err(database_error)?;
        Ok(())
    }

    pub fn list_local_music_tracks(
        &self,
        query: Option<&str>,
    ) -> Result<Vec<LocalMusicTrackRecord>> {
        let pattern = format!("%{}%", query.unwrap_or("").trim());
        let mut statement = self
            .connection
            .prepare(
                "SELECT id, folder_id, file_path, title, artist, album, duration_ms, format, modified_at
                 FROM music_local_tracks
                 WHERE title LIKE ?1 COLLATE NOCASE
                    OR artist LIKE ?1 COLLATE NOCASE
                    OR album LIKE ?1 COLLATE NOCASE
                 ORDER BY artist COLLATE NOCASE ASC, album COLLATE NOCASE ASC, title COLLATE NOCASE ASC",
            )
            .map_err(database_error)?;
        let rows = statement
            .query_map(params![pattern], |row| {
                Ok(LocalMusicTrackRecord {
                    id: row.get(0)?,
                    folder_id: row.get(1)?,
                    file_path: row.get(2)?,
                    title: row.get(3)?,
                    artist: row.get(4)?,
                    album: row.get(5)?,
                    duration_ms: row.get(6)?,
                    format: row.get(7)?,
                    modified_at: row.get(8)?,
                })
            })
            .map_err(database_error)?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(database_error)
    }

    pub fn get_local_music_track_path(&self, track_id: &str) -> Result<Option<String>> {
        self.connection
            .query_row(
                "SELECT file_path FROM music_local_tracks WHERE id = ?1",
                params![track_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(database_error)
    }

    pub fn get_local_music_track_root(&self, track_id: &str) -> Result<Option<String>> {
        self.connection
            .query_row(
                "SELECT f.path FROM music_folders f JOIN music_local_tracks t ON t.folder_id = f.id WHERE t.id = ?1",
                params![track_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(database_error)
    }

    pub fn list_music_playlists(&self) -> Result<Vec<MusicPlaylistRecord>> {
        let mut stmt = self
            .connection
            .prepare(
                "SELECT id, name, provider, created_at FROM music_playlists ORDER BY name COLLATE NOCASE ASC",
            )
            .map_err(database_error)?;
        let mut playlists = stmt
            .query_map([], |row| {
                Ok(MusicPlaylistRecord {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    provider: row.get(2)?,
                    created_at: row.get(3)?,
                    items: Vec::new(),
                })
            })
            .map_err(database_error)?
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(database_error)?;

        let mut item_stmt = self
            .connection
            .prepare(
                "SELECT playlist_id, position, provider, track_id, title, artist, album, duration_ms
                 FROM music_playlist_items
                 WHERE playlist_id = ?1
                 ORDER BY position ASC",
            )
            .map_err(database_error)?;
        for playlist in &mut playlists {
            playlist.items = item_stmt
                .query_map(params![playlist.id], |row| {
                    Ok(MusicPlaylistItemRecord {
                        playlist_id: row.get(0)?,
                        position: row.get(1)?,
                        provider: row.get(2)?,
                        track_id: row.get(3)?,
                        title: row.get(4)?,
                        artist: row.get(5)?,
                        album: row.get(6)?,
                        duration_ms: row.get(7)?,
                    })
                })
                .map_err(database_error)?
                .collect::<std::result::Result<Vec<_>, _>>()
                .map_err(database_error)?;
        }
        Ok(playlists)
    }

    pub fn create_music_playlist(&self, name: &str, provider: &str) -> Result<MusicPlaylistRecord> {
        let trimmed = name.trim();
        if trimmed.is_empty() || trimmed.len() > 80 {
            return Err(GccError::Database(
                "Playlist name must be between 1 and 80 characters.".into(),
            ));
        }
        self.connection
            .execute(
                "INSERT INTO music_playlists(name, provider) VALUES (?1, ?2)",
                params![trimmed, provider],
            )
            .map_err(database_error)?;
        let id = self.connection.last_insert_rowid();
        self.connection
            .query_row(
                "SELECT id, name, provider, created_at FROM music_playlists WHERE id = ?1",
                params![id],
                |row| {
                    Ok(MusicPlaylistRecord {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        provider: row.get(2)?,
                        created_at: row.get(3)?,
                        items: Vec::new(),
                    })
                },
            )
            .map_err(database_error)
    }

    pub fn delete_music_playlist(&self, playlist_id: i64) -> Result<()> {
        self.connection
            .execute(
                "DELETE FROM music_playlists WHERE id = ?1",
                params![playlist_id],
            )
            .map_err(database_error)?;
        Ok(())
    }

    pub fn add_track_to_playlist(
        &self,
        playlist_id: i64,
        provider: &str,
        track_id: &str,
        title: &str,
        artist: &str,
        album: &str,
        duration_ms: Option<i64>,
    ) -> Result<()> {
        let next_pos: i64 = self
            .connection
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM music_playlist_items WHERE playlist_id = ?1",
                params![playlist_id],
                |row| row.get(0),
            )
            .map_err(database_error)?;
        self.connection
            .execute(
                "INSERT INTO music_playlist_items
                 (playlist_id, position, provider, track_id, title, artist, album, duration_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![
                    playlist_id,
                    next_pos,
                    provider,
                    track_id,
                    title,
                    artist,
                    album,
                    duration_ms
                ],
            )
            .map_err(database_error)?;
        Ok(())
    }

    pub fn remove_playlist_item(&self, playlist_id: i64, position: i64) -> Result<()> {
        self.connection
            .execute(
                "DELETE FROM music_playlist_items WHERE playlist_id = ?1 AND position = ?2",
                params![playlist_id, position],
            )
            .map_err(database_error)?;
        Ok(())
    }

    pub fn list_collections(&self) -> Result<Vec<GameCollection>> {
        let mut statement = self
            .connection
            .prepare("SELECT id, name FROM game_collections ORDER BY name COLLATE NOCASE")
            .map_err(database_error)?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(database_error)?;
        let mut collections = Vec::new();
        for row in rows {
            let (id, name) = row.map_err(database_error)?;
            let mut members = self
                .connection
                .prepare(
                    "SELECT gcc_id FROM collection_games WHERE collection_id=?1 ORDER BY gcc_id",
                )
                .map_err(database_error)?;
            let game_ids = members
                .query_map([id], |row| row.get::<_, String>(0))
                .map_err(database_error)?
                .collect::<std::result::Result<Vec<_>, _>>()
                .map_err(database_error)?;
            collections.push(GameCollection { id, name, game_ids });
        }
        Ok(collections)
    }

    pub fn save_collection(&self, id: Option<i64>, name: &str, game_ids: &[String]) -> Result<i64> {
        let name = name.trim();
        if name.is_empty() || name.chars().count() > 80 || name.chars().any(char::is_control) {
            return Err(GccError::Database(
                "Collection names must contain 1–80 printable characters.".into(),
            ));
        }
        let tx = self
            .connection
            .unchecked_transaction()
            .map_err(database_error)?;
        let id = if let Some(id) = id {
            let changed = tx
                .execute(
                    "UPDATE game_collections SET name=?1 WHERE id=?2",
                    params![name, id],
                )
                .map_err(database_error)?;
            if changed == 0 {
                return Err(GccError::Database("Collection not found.".into()));
            }
            id
        } else {
            tx.execute("INSERT INTO game_collections(name) VALUES (?1)", [name])
                .map_err(database_error)?;
            tx.last_insert_rowid()
        };
        tx.execute("DELETE FROM collection_games WHERE collection_id=?1", [id])
            .map_err(database_error)?;
        for game_id in game_ids.iter().collect::<HashSet<_>>() {
            tx.execute(
                "INSERT INTO collection_games(collection_id,gcc_id) VALUES (?1,?2)",
                params![id, game_id],
            )
            .map_err(database_error)?;
        }
        tx.commit().map_err(database_error)?;
        Ok(id)
    }

    pub fn delete_collection(&self, id: i64) -> Result<()> {
        let changed = self
            .connection
            .execute("DELETE FROM game_collections WHERE id=?1", [id])
            .map_err(database_error)?;
        if changed == 0 {
            return Err(GccError::Database("Collection not found.".into()));
        }
        Ok(())
    }

    /// Upserts a complete provider snapshot atomically and marks only providers
    /// that scanned successfully as reconciled. Manual entries are not cleared.
    pub fn sync_discovered_games(
        &mut self,
        games: &[GameEntry],
        completed_providers: &[ProviderId],
    ) -> Result<()> {
        let transaction = self.connection.transaction().map_err(database_error)?;
        for provider in completed_providers {
            if *provider != ProviderId::Manual {
                transaction
                    .execute(
                        "UPDATE installations SET installed = 0
                         WHERE game_id IN (
                             SELECT game_id FROM external_game_ids WHERE provider_id = ?1
                         )",
                        [provider.as_str()],
                    )
                    .map_err(database_error)?;
            }
        }
        for game in games {
            sync_game(&transaction, game)?;
        }
        transaction.commit().map_err(database_error)
    }

    pub fn needs_initial_scan(&self) -> Result<bool> {
        self.connection
            .query_row(
                "SELECT NOT EXISTS(SELECT 1 FROM provider_scan_state)",
                [],
                |row| row.get::<_, bool>(0),
            )
            .map_err(database_error)
    }

    pub fn record_provider_scan(&mut self, scan: &LibraryScanResult) -> Result<()> {
        let transaction = self.connection.transaction().map_err(database_error)?;
        for report in &scan.provider_capabilities {
            let error = scan
                .provider_errors
                .iter()
                .find(|error| error.provider == report.provider)
                .map(|error| error.message.as_str());
            if let Some(error) = error {
                transaction
                    .execute(
                        "INSERT INTO provider_scan_state(provider_id, last_error)
                         VALUES (?1, ?2)
                         ON CONFLICT(provider_id) DO UPDATE SET
                           last_error = excluded.last_error, updated_at = CURRENT_TIMESTAMP",
                        params![report.provider.as_str(), error],
                    )
                    .map_err(database_error)?;
            } else if scan.scanned_providers.contains(&report.provider) {
                transaction
                    .execute(
                        "INSERT INTO provider_scan_state(provider_id, last_success_at, last_error)
                         VALUES (?1, ?2, NULL)
                         ON CONFLICT(provider_id) DO UPDATE SET
                           last_success_at = excluded.last_success_at,
                           last_error = NULL, updated_at = CURRENT_TIMESTAMP",
                        params![report.provider.as_str(), timestamp_now()],
                    )
                    .map_err(database_error)?;
            }
        }
        transaction.commit().map_err(database_error)
    }

    pub fn get_scanned_providers(&self) -> Result<Vec<ProviderId>> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT provider_id FROM provider_scan_state
                 WHERE last_success_at IS NOT NULL ORDER BY provider_id",
            )
            .map_err(database_error)?;
        let rows = statement
            .query_map([], |row| row.get::<_, String>(0))
            .map_err(database_error)?;
        rows.map(|row| parse_provider(&row.map_err(database_error)?))
            .collect()
    }

    pub fn get_provider_scan_errors(&self) -> Result<Vec<ProviderScanError>> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT provider_id, last_error FROM provider_scan_state
                 WHERE last_error IS NOT NULL ORDER BY provider_id",
            )
            .map_err(database_error)?;
        let rows = statement
            .query_map([], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(database_error)?;
        rows.map(|row| {
            let (provider, message) = row.map_err(database_error)?;
            Ok(ProviderScanError {
                provider: parse_provider(&provider)?,
                message,
            })
        })
        .collect()
    }

    pub fn get_all_games(&self) -> Result<Vec<GameEntry>> {
        let overrides = self.artwork_overrides()?;
        let mut statement = self
            .connection
            .prepare(
                r#"SELECT g.gcc_id, e.provider_id, e.external_id, p.id, g.title,
                        g.is_favorite, g.metadata_json, i.install_directory, i.installed,
                        COALESCE(l.launch_action_json, ''), i.executable_path,
                        COALESCE(l.launch_arguments, '[]'),
                        COALESCE(l.execution_target, '"Unknown"'), l.launcher
                 FROM games g
                 JOIN external_game_ids e ON e.game_id = g.id
                 JOIN platforms p ON p.id = e.platform_id
                 LEFT JOIN installations i ON i.game_id = g.id AND i.platform_id = p.id
                 LEFT JOIN launch_configs l ON l.game_id = g.id AND l.platform_id = p.id
                 ORDER BY g.title COLLATE NOCASE"#,
            )
            .map_err(database_error)?;
        let rows = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, i64>(5)? != 0,
                    row.get::<_, String>(6)?,
                    row.get::<_, Option<String>>(7)?,
                    row.get::<_, Option<i64>>(8)?.unwrap_or(0) != 0,
                    row.get::<_, String>(9)?,
                    row.get::<_, Option<String>>(10)?,
                    row.get::<_, String>(11)?,
                    row.get::<_, String>(12)?,
                    row.get::<_, Option<String>>(13)?,
                ))
            })
            .map_err(database_error)?;
        let mut games = Vec::new();
        for row in rows {
            let (
                gcc_id,
                provider,
                external_id,
                platform,
                title,
                is_favorite,
                metadata_json,
                install_directory,
                is_installed,
                launch_action_json,
                legacy_executable,
                arguments_json,
                target_json,
                launcher,
            ) = row.map_err(database_error)?;
            let id = gcc_id.parse::<GameId>().map_err(|error| {
                GccError::Database(format!("Invalid stored GCC game ID: {error}"))
            })?;
            let provider = parse_provider(&provider)?;
            let launch_action = if launch_action_json.is_empty() {
                legacy_executable
                    .map(legacy_launch_action)
                    .unwrap_or_else(|| LaunchAction::Unsupported {
                        reason: "No launch action is configured.".into(),
                    })
            } else {
                serde_json::from_str(&launch_action_json).map_err(GccError::from)?
            };
            let mut metadata: gcc_core::GameMetadata =
                serde_json::from_str(&metadata_json).map_err(GccError::from)?;
            if let Some(cover) = overrides.get(&(gcc_id.clone(), "cover".to_owned())) {
                metadata.cover_art = Some(cover.clone());
                metadata.cover_is_custom = true;
            }
            if let Some(background) = overrides.get(&(gcc_id.clone(), "background".to_owned())) {
                metadata.background_art = Some(background.clone());
            }
            let launch_arguments = serde_json::from_str(&arguments_json).map_err(GccError::from)?;
            let target =
                serde_json::from_str(&target_json).unwrap_or_else(|_| match target_json.as_str() {
                    "\"native_windows\"" => ExecutionTarget::NativeWindows,
                    "\"native_linux\"" => ExecutionTarget::NativeLinux,
                    "\"unknown\"" => ExecutionTarget::Unknown,
                    _ => ExecutionTarget::Unknown,
                });
            let provider_game_id = ProviderGameId::new(provider, external_id);
            let legacy_ids = self.get_legacy_ids(&gcc_id)?;
            games.push(GameEntry {
                id,
                provider_game_id,
                title,
                platform: parse_platform(&platform)?,
                launcher,
                launch_action,
                install_directory,
                launch_arguments,
                target,
                is_favorite,
                is_installed,
                legacy_ids,
                metadata,
            });
        }
        Ok(games)
    }

    fn artwork_overrides(&self) -> Result<std::collections::HashMap<(String, String), String>> {
        let mut statement = self
            .connection
            .prepare("SELECT gcc_id, kind, reference FROM game_artwork_overrides")
            .map_err(database_error)?;
        let rows = statement
            .query_map([], |row| Ok(((row.get(0)?, row.get(1)?), row.get(2)?)))
            .map_err(database_error)?;
        rows.collect::<std::result::Result<_, _>>()
            .map_err(database_error)
    }

    pub fn set_artwork_override(
        &self,
        id: &GameId,
        kind: &str,
        reference: Option<&str>,
    ) -> Result<()> {
        self.game_row_id(id)?;
        if !matches!(kind, "cover" | "background") {
            return Err(GccError::Database("Invalid artwork kind.".into()));
        }
        match reference {
            Some(value) => self.connection.execute(
                "INSERT INTO game_artwork_overrides(gcc_id, kind, reference) VALUES (?1, ?2, ?3)
                 ON CONFLICT(gcc_id, kind) DO UPDATE SET reference=excluded.reference",
                params![id.to_string(), kind, value],
            ),
            None => self.connection.execute(
                "DELETE FROM game_artwork_overrides WHERE gcc_id=?1 AND kind=?2",
                params![id.to_string(), kind],
            ),
        }
        .map_err(database_error)?;
        Ok(())
    }

    pub fn hidden_game_ids(&self) -> Result<Vec<String>> {
        let mut statement = self
            .connection
            .prepare("SELECT gcc_id FROM hidden_games ORDER BY gcc_id")
            .map_err(database_error)?;
        let rows = statement
            .query_map([], |row| row.get(0))
            .map_err(database_error)?;
        rows.collect::<std::result::Result<_, _>>()
            .map_err(database_error)
    }

    /// Hiding is reversible and leaves provider identities, sessions and collections intact.
    pub fn set_game_hidden(&self, id: &GameId, hidden: bool) -> Result<()> {
        self.game_row_id(id)?;
        if hidden {
            self.connection.execute(
                "INSERT OR IGNORE INTO hidden_games(gcc_id) VALUES (?1)",
                [id.to_string()],
            )
        } else {
            self.connection
                .execute("DELETE FROM hidden_games WHERE gcc_id=?1", [id.to_string()])
        }
        .map_err(database_error)?;
        Ok(())
    }

    fn get_legacy_ids(&self, gcc_id: &str) -> Result<Vec<String>> {
        let mut statement = self
            .connection
            .prepare("SELECT legacy_id FROM legacy_game_ids WHERE gcc_id = ?1")
            .map_err(database_error)?;
        let rows = statement
            .query_map([gcc_id], |row| row.get(0))
            .map_err(database_error)?;
        rows.map(|row| row.map_err(database_error)).collect()
    }

    pub fn get_game_profile(&self, game_id: &GameId) -> Result<GameProfile> {
        let row_id = self.game_row_id(game_id)?;
        let settings: String = self
            .connection
            .query_row(
                "SELECT settings_json FROM game_profiles WHERE game_id = ?1",
                [row_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(database_error)?
            .unwrap_or_else(|| "{}".into());
        let mut profile: GameProfile = serde_json::from_str(&settings).map_err(GccError::from)?;
        let arguments: String = self
            .connection
            .query_row(
                "SELECT launch_arguments FROM launch_configs WHERE game_id = ?1 LIMIT 1",
                [row_id],
                |row| row.get(0),
            )
            .map_err(database_error)?;
        profile.launch_arguments = serde_json::from_str(&arguments).map_err(GccError::from)?;
        Ok(profile)
    }

    pub fn save_game_profile(&self, game_id: &GameId, profile: &GameProfile) -> Result<()> {
        profile.validate()?;
        let transaction = self
            .connection
            .unchecked_transaction()
            .map_err(database_error)?;
        let row_id = find_game_row(&transaction, game_id)?;
        let action: String = transaction
            .query_row(
                "SELECT launch_action_json FROM launch_configs WHERE game_id = ?1 LIMIT 1",
                [row_id],
                |row| row.get(0),
            )
            .map_err(database_error)?;
        let action: LaunchAction = serde_json::from_str(&action).map_err(GccError::from)?;
        if !profile.launch_arguments.is_empty()
            && !matches!(action, LaunchAction::Executable { .. })
        {
            return Err(GccError::Database(
                "Direct launch arguments are unavailable for store handoffs.".into(),
            ));
        }
        let stored: String = transaction
            .query_row(
                "SELECT settings_json FROM game_profiles WHERE game_id = ?1",
                [row_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(database_error)?
            .unwrap_or_else(|| "{}".into());
        let mut settings: serde_json::Value =
            serde_json::from_str(&stored).map_err(GccError::from)?;
        let object = settings
            .as_object_mut()
            .ok_or_else(|| GccError::Database("Invalid stored game profile.".into()))?;
        let values = serde_json::to_value(profile).map_err(GccError::from)?;
        for (key, value) in values.as_object().expect("profile serializes as object") {
            if key != "launch_arguments" {
                object.insert(key.clone(), value.clone());
            }
        }
        transaction
            .execute(
                "INSERT INTO game_profiles(game_id, settings_json) VALUES (?1, ?2)
             ON CONFLICT(game_id) DO UPDATE SET settings_json = excluded.settings_json",
                params![
                    row_id,
                    serde_json::to_string(&settings).map_err(GccError::from)?
                ],
            )
            .map_err(database_error)?;
        transaction
            .execute(
                "UPDATE launch_configs SET launch_arguments = ?1 WHERE game_id = ?2",
                params![
                    serde_json::to_string(&profile.launch_arguments).map_err(GccError::from)?,
                    row_id
                ],
            )
            .map_err(database_error)?;
        transaction.commit().map_err(database_error)
    }

    pub fn save_enriched_metadata(
        &self,
        game_id: &GameId,
        incoming: gcc_core::GameMetadata,
    ) -> Result<()> {
        let tx = self
            .connection
            .unchecked_transaction()
            .map_err(database_error)?;
        let stored: String = tx
            .query_row(
                "SELECT metadata_json FROM games WHERE gcc_id=?1",
                [game_id.to_string()],
                |row| row.get(0),
            )
            .map_err(database_error)?;
        let old: gcc_core::GameMetadata = serde_json::from_str(&stored).map_err(GccError::from)?;
        let metadata = gcc_core::GameMetadata {
            cover_art: old.cover_art.or(incoming.cover_art),
            cover_is_custom: old.cover_is_custom,
            background_art: old.background_art.or(incoming.background_art),
            icon_art: old.icon_art.or(incoming.icon_art),
            description: incoming.description.or(old.description),
            developer: incoming.developer.or(old.developer),
            publisher: incoming.publisher.or(old.publisher),
            release_date: incoming.release_date.or(old.release_date),
            genres: if incoming.genres.is_empty() {
                old.genres
            } else {
                incoming.genres
            },
            source: incoming.source.or(old.source),
            source_url: incoming.source_url.or(old.source_url),
            updated_at: incoming.updated_at.or(old.updated_at),
        };
        let json = serde_json::to_string(&metadata).map_err(GccError::from)?;
        tx.execute(
            "UPDATE games SET metadata_json=?1,updated_at=CURRENT_TIMESTAMP WHERE gcc_id=?2",
            params![json, game_id.to_string()],
        )
        .map_err(database_error)?;
        tx.commit().map_err(database_error)
    }

    pub fn set_cover_art(&self, game_id: &GameId, url: &str) -> Result<()> {
        let transaction = self
            .connection
            .unchecked_transaction()
            .map_err(database_error)?;
        let stored: String = transaction
            .query_row(
                "SELECT metadata_json FROM games WHERE gcc_id = ?1",
                [game_id.to_string()],
                |row| row.get(0),
            )
            .map_err(database_error)?;
        let mut metadata: gcc_core::GameMetadata =
            serde_json::from_str(&stored).map_err(GccError::from)?;
        metadata.cover_art = Some(url.to_owned());
        let json = serde_json::to_string(&metadata).map_err(GccError::from)?;
        transaction.execute(
            "UPDATE games SET metadata_json = ?1, updated_at = CURRENT_TIMESTAMP WHERE gcc_id = ?2",
            params![json, game_id.to_string()]
        ).map_err(database_error)?;
        transaction.commit().map_err(database_error)
    }

    pub fn set_favorite(&self, game_id: &GameId, is_favorite: bool) -> Result<()> {
        let changed = self
            .connection
            .execute(
                "UPDATE games SET is_favorite = ?1, updated_at = CURRENT_TIMESTAMP WHERE gcc_id = ?2",
                params![is_favorite, game_id.to_string()],
            )
            .map_err(database_error)?;
        if changed == 0 {
            return Err(GccError::Database(format!("Game {game_id} was not found.")));
        }
        Ok(())
    }

    /// Migrates IDs saved by the previous localStorage favorites list. Unknown
    /// values are ignored so stale favorites cannot block the library screen.
    pub fn migrate_legacy_favorites(&self, legacy_ids: &[String]) -> Result<Vec<String>> {
        let transaction = self
            .connection
            .unchecked_transaction()
            .map_err(database_error)?;
        let mut unresolved = Vec::new();
        for legacy_id in legacy_ids {
            let mapped = transaction
                .query_row(
                    "SELECT EXISTS(
                         SELECT 1 FROM legacy_game_ids WHERE legacy_id = ?1
                         UNION ALL SELECT 1 FROM games WHERE gcc_id = ?1
                     )",
                    [legacy_id],
                    |row| row.get::<_, bool>(0),
                )
                .map_err(database_error)?;
            if !mapped {
                unresolved.push(legacy_id.clone());
                continue;
            }
            transaction
                .execute(
                    "UPDATE games SET is_favorite = 1, updated_at = CURRENT_TIMESTAMP
                     WHERE gcc_id = ?1 OR gcc_id IN (
                         SELECT gcc_id FROM legacy_game_ids WHERE legacy_id = ?1
                     )",
                    [legacy_id],
                )
                .map_err(database_error)?;
        }
        transaction.commit().map_err(database_error)?;
        Ok(unresolved)
    }

    pub fn set_launch_arguments(&self, game_id: &GameId, arguments: &[String]) -> Result<()> {
        let transaction = self
            .connection
            .unchecked_transaction()
            .map_err(database_error)?;
        let row_id = find_game_row(&transaction, game_id)?;
        transaction
            .execute(
                "UPDATE launch_configs SET launch_arguments = ?1 WHERE game_id = ?2",
                params![
                    serde_json::to_string(arguments).map_err(GccError::from)?,
                    row_id
                ],
            )
            .map_err(database_error)?;
        transaction.commit().map_err(database_error)
    }

    pub fn insert_session(&self, session: &GameSessionRecord) -> Result<()> {
        let row_id = self.game_row_id(&session.game_id)?;
        let playtime_seconds = i64::try_from(session.playtime_seconds)
            .map_err(|_| GccError::Database("Session playtime is too large to store.".into()))?;
        self.connection
            .execute(
                "INSERT INTO session_records(id, game_id, status, started_at, ended_at,
                   playtime_seconds, process_pid, details_json)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(id) DO UPDATE SET status = excluded.status,
                   started_at = excluded.started_at,
                   ended_at = excluded.ended_at, playtime_seconds = excluded.playtime_seconds,
                   process_pid = excluded.process_pid, details_json = excluded.details_json",
                params![
                    session.id.to_string(),
                    row_id,
                    session_status_str(session.status),
                    session.started_at,
                    session.ended_at,
                    playtime_seconds,
                    session.process_pid.map(i64::from),
                    session.details.to_string()
                ],
            )
            .map_err(database_error)?;
        Ok(())
    }

    pub fn save_benchmark(
        &self,
        session_id: uuid::Uuid,
        metrics: &serde_json::Value,
    ) -> Result<()> {
        self.connection
            .execute(
                "INSERT INTO performance_benchmarks(session_id, metrics_json) VALUES (?1, ?2)
             ON CONFLICT(session_id) DO UPDATE SET metrics_json = excluded.metrics_json",
                params![session_id.to_string(), metrics.to_string()],
            )
            .map_err(database_error)?;
        Ok(())
    }

    pub fn benchmark_history(&self) -> Result<Vec<serde_json::Value>> {
        self.game_benchmark_history(None)
    }

    pub fn game_benchmark_history(
        &self,
        game_id: Option<&GameId>,
    ) -> Result<Vec<serde_json::Value>> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT b.session_id, g.gcc_id, g.title, b.created_at, b.metrics_json
             FROM performance_benchmarks b JOIN session_records s ON s.id = b.session_id
             JOIN games g ON g.id = s.game_id WHERE (?1 IS NULL OR g.gcc_id = ?1)
             ORDER BY b.created_at DESC LIMIT 100",
            )
            .map_err(database_error)?;
        let rows = statement
            .query_map([game_id.map(ToString::to_string)], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                ))
            })
            .map_err(database_error)?;
        rows.map(|row| {
            let (id, game_id, title, created_at, metrics) = row.map_err(database_error)?;
            let metrics: serde_json::Value = serde_json::from_str(&metrics).map_err(GccError::from)?;
            Ok(serde_json::json!({"session_id": id, "game_id": game_id, "title": title, "created_at": created_at, "metrics": metrics}))
        }).collect()
    }

    pub fn get_sessions(&self, game_id: Option<&GameId>) -> Result<Vec<GameSessionRecord>> {
        let mut statement = self
            .connection
            .prepare(
                "SELECT sr.id, g.gcc_id, sr.status, sr.started_at, sr.ended_at,
                        sr.playtime_seconds, sr.process_pid, sr.details_json
                 FROM session_records sr JOIN games g ON g.id = sr.game_id
                 WHERE (?1 IS NULL OR g.gcc_id = ?1)
                 ORDER BY sr.started_at DESC",
            )
            .map_err(database_error)?;
        let rows = statement
            .query_map([game_id.map(ToString::to_string)], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<String>>(4)?,
                    row.get::<_, i64>(5)?.max(0) as u64,
                    row.get::<_, Option<i64>>(6)?
                        .and_then(|pid| u32::try_from(pid).ok()),
                    row.get::<_, String>(7)?,
                ))
            })
            .map_err(database_error)?;
        rows.map(|row| {
            let (id, game_id, status, started_at, ended_at, playtime_seconds, process_pid, details) =
                row.map_err(database_error)?;
            Ok(GameSessionRecord {
                id: uuid::Uuid::parse_str(&id)
                    .map_err(|error| GccError::Database(format!("Invalid session ID: {error}")))?,
                game_id: game_id.parse().map_err(|error| {
                    GccError::Database(format!("Invalid session game ID: {error}"))
                })?,
                status: parse_session_status(&status)?,
                started_at,
                ended_at,
                playtime_seconds,
                process_pid,
                details: serde_json::from_str(&details).map_err(GccError::from)?,
            })
        })
        .collect()
    }

    pub fn get_compatibility(&self, game_id: &GameId) -> Result<Vec<CompatibilityRecord>> {
        let row_id = self.game_row_id(game_id)?;
        let mut statement = self
            .connection
            .prepare(
                "SELECT target_platform, status, source, source_url, checked_at
             FROM compatibility_records WHERE game_id = ?1 ORDER BY checked_at DESC",
            )
            .map_err(database_error)?;
        let rows = statement
            .query_map([row_id], |row| {
                Ok(CompatibilityRecord {
                    game_id: game_id.clone(),
                    platform: row.get(0)?,
                    status: row.get(1)?,
                    source: row.get(2)?,
                    source_url: row.get(3)?,
                    checked_at: row.get(4)?,
                })
            })
            .map_err(database_error)?;
        rows.collect::<std::result::Result<Vec<_>, _>>()
            .map_err(database_error)
    }

    pub fn upsert_compatibility(&self, record: &CompatibilityRecord) -> Result<()> {
        let row_id = self.game_row_id(&record.game_id)?;
        self.connection
            .execute(
                "INSERT INTO compatibility_records(game_id, target_platform, status, source, source_url, checked_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(game_id, target_platform, source) DO UPDATE SET
                   status = excluded.status, source_url = excluded.source_url, checked_at = excluded.checked_at",
                params![row_id, record.platform, record.status, record.source, record.source_url, record.checked_at],
            )
            .map_err(database_error)?;
        Ok(())
    }

    fn game_row_id(&self, game_id: &GameId) -> Result<i64> {
        self.connection
            .query_row(
                "SELECT id FROM games WHERE gcc_id = ?1",
                [game_id.to_string()],
                |row| row.get(0),
            )
            .optional()
            .map_err(database_error)?
            .ok_or_else(|| GccError::Database(format!("Game {game_id} was not found.")))
    }
}

fn sync_game(transaction: &Transaction<'_>, game: &GameEntry) -> Result<()> {
    let platform = game.platform.as_str();
    let display_name = match game.platform {
        PlatformId::Steam => "Steam",
        PlatformId::Heroic => "Heroic",
        PlatformId::Epic => "Epic Games Store",
        PlatformId::Gog => "GOG",
        PlatformId::Ubisoft => "Ubisoft Connect",
        PlatformId::BattleNet => "Battle.net",
        PlatformId::Ea => "EA App",
        PlatformId::Riot => "Riot Games",
        PlatformId::Xbox => "Xbox / PC Game Pass",
        PlatformId::Amazon => "Amazon Games",
        PlatformId::Itch => "itch.io",
        PlatformId::Manual => "Manual",
    };
    transaction
        .execute(
            "INSERT INTO platforms(id, display_name) VALUES (?1, ?2)
             ON CONFLICT(id) DO UPDATE SET display_name = excluded.display_name",
            params![platform, display_name],
        )
        .map_err(database_error)?;

    let provider = game.provider_game_id.provider.as_str();
    let external_id = &game.provider_game_id.external_id;
    let prior = transaction
        .query_row(
            "SELECT g.id FROM games g
             JOIN external_game_ids e ON e.game_id = g.id
             WHERE e.provider_id = ?1 AND e.external_id = ?2",
            params![provider, external_id],
            |row| row.get::<_, i64>(0),
        )
        .optional()
        .map_err(database_error)?;
    let mut metadata = game.metadata.clone();
    if let Some(row_id) = prior {
        let stored: String = transaction
            .query_row(
                "SELECT metadata_json FROM games WHERE id = ?1",
                [row_id],
                |row| row.get(0),
            )
            .map_err(database_error)?;
        let old: gcc_core::GameMetadata = serde_json::from_str(&stored).map_err(GccError::from)?;
        // Preserve a cover selected by the user across provider rescans.
        metadata.cover_art = old.cover_art.or(metadata.cover_art);
        metadata.background_art = metadata.background_art.or(old.background_art);
        metadata.icon_art = metadata.icon_art.or(old.icon_art);
        metadata.description = metadata.description.or(old.description);
        metadata.developer = metadata.developer.or(old.developer);
        metadata.publisher = metadata.publisher.or(old.publisher);
        metadata.release_date = metadata.release_date.or(old.release_date);
        if metadata.genres.is_empty() {
            metadata.genres = old.genres;
        }
        metadata.source = metadata.source.or(old.source);
        metadata.source_url = metadata.source_url.or(old.source_url);
        metadata.updated_at = metadata.updated_at.or(old.updated_at);
    }
    let metadata_json = serde_json::to_string(&metadata).map_err(GccError::from)?;
    let action_json = serde_json::to_string(&game.launch_action).map_err(GccError::from)?;
    let arguments_json = serde_json::to_string(&game.launch_arguments).map_err(GccError::from)?;
    let target_json = serde_json::to_string(&game.target).map_err(GccError::from)?;
    let game_row = if let Some(row_id) = prior {
        transaction
            .execute(
                "UPDATE games SET title = ?1,
                   metadata_json = CASE WHEN ?2 = '{}' THEN metadata_json ELSE ?2 END,
                   updated_at = CURRENT_TIMESTAMP WHERE id = ?3",
                params![game.title, metadata_json, row_id],
            )
            .map_err(database_error)?;
        row_id
    } else {
        transaction
            .execute(
                "INSERT INTO games(gcc_id, title, is_favorite, metadata_json)
                 VALUES (?1, ?2, ?3, ?4)",
                params![
                    game.id.to_string(),
                    game.title,
                    game.is_favorite,
                    metadata_json
                ],
            )
            .map_err(database_error)?;
        let row_id = transaction.last_insert_rowid();
        transaction
            .execute(
                "INSERT INTO external_game_ids(game_id, platform_id, provider_id, external_id)
                 VALUES (?1, ?2, ?3, ?4)",
                params![row_id, platform, provider, external_id],
            )
            .map_err(database_error)?;
        row_id
    };

    transaction
        .execute(
            "UPDATE external_game_ids SET platform_id = ?1
             WHERE provider_id = ?2 AND external_id = ?3",
            params![platform, provider, external_id],
        )
        .map_err(database_error)?;

    transaction
        .execute(
            "INSERT INTO installations(game_id, platform_id, install_directory, executable_path, installed)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(game_id, platform_id) DO UPDATE SET
               install_directory = excluded.install_directory,
               executable_path = excluded.executable_path,
               installed = excluded.installed",
            params![
                game_row,
                platform,
                game.install_directory,
                match &game.launch_action {
                    LaunchAction::Executable { path } => Some(path.as_str()),
                    _ => None,
                },
                game.is_installed
            ],
        )
        .map_err(database_error)?;
    transaction
        .execute(
            "INSERT INTO launch_configs(game_id, platform_id, launcher, launch_arguments, execution_target, launch_action_json)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(game_id, platform_id) DO UPDATE SET launcher = excluded.launcher,
               launch_arguments = launch_configs.launch_arguments, execution_target = excluded.execution_target,
               launch_action_json = excluded.launch_action_json",
            params![game_row, platform, game.launcher, arguments_json, target_json, action_json],
        )
        .map_err(database_error)?;
    let stored_gcc_id = transaction
        .query_row(
            "SELECT gcc_id FROM games WHERE id = ?1",
            [game_row],
            |row| row.get::<_, String>(0),
        )
        .map_err(database_error)?;
    for legacy_id in &game.legacy_ids {
        transaction
            .execute(
                "INSERT INTO legacy_game_ids(legacy_id, gcc_id) VALUES (?1, ?2)
                 ON CONFLICT(legacy_id) DO UPDATE SET gcc_id = excluded.gcc_id",
                params![legacy_id, stored_gcc_id],
            )
            .map_err(database_error)?;
    }
    Ok(())
}

fn find_game_row(transaction: &Transaction<'_>, game_id: &GameId) -> Result<i64> {
    transaction
        .query_row(
            "SELECT id FROM games WHERE gcc_id = ?1",
            [game_id.to_string()],
            |row| row.get(0),
        )
        .optional()
        .map_err(database_error)?
        .ok_or_else(|| GccError::Database(format!("Game {game_id} was not found.")))
}

fn add_column(
    transaction: &Transaction<'_>,
    table: &str,
    name: &str,
    definition: &str,
) -> Result<()> {
    let mut statement = transaction
        .prepare(&format!("PRAGMA table_info({table})"))
        .map_err(database_error)?;
    let names = statement
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(database_error)?
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(database_error)?;
    drop(statement);
    if !names.iter().any(|column| column == name) {
        transaction
            .execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {definition};"))
            .map_err(database_error)?;
    }
    Ok(())
}

fn migrate_legacy_provider_ids(transaction: &Transaction<'_>) -> Result<Vec<(i64, String)>> {
    let mut statement = transaction
        .prepare("SELECT game_id, platform_id, external_id FROM external_game_ids")
        .map_err(database_error)?;
    let records = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
            ))
        })
        .map_err(database_error)?
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(database_error)?;
    drop(statement);
    let mut legacy_ids = Vec::with_capacity(records.len());
    for (game_row, platform, old_id) in records {
        legacy_ids.push((game_row, old_id.clone()));
        let (provider, external_id) = normalize_legacy_identity(&platform, &old_id);
        transaction
            .execute(
                "UPDATE external_game_ids SET provider_id = ?1, external_id = ?2 WHERE game_id = ?3 AND platform_id = ?4",
                params![provider, external_id, game_row, platform],
            )
            .map_err(database_error)?;
    }
    Ok(legacy_ids)
}

fn normalize_legacy_identity(platform: &str, old_id: &str) -> (&'static str, String) {
    if let Some(id) = old_id.strip_prefix("heroic_legendary_") {
        return ("heroic", format!("epic:{}", decode_legacy_component(id)));
    }
    if let Some(id) = old_id.strip_prefix("heroic_gog_") {
        return ("heroic", format!("gog:{}", decode_legacy_component(id)));
    }
    match platform {
        "steam" => (
            "steam",
            old_id.strip_prefix("steam_").unwrap_or(old_id).to_owned(),
        ),
        "epic" => (
            "epic",
            old_id.strip_prefix("epic_").unwrap_or(old_id).to_owned(),
        ),
        "gog" => (
            "heroic",
            format!(
                "gog:{}",
                decode_legacy_component(old_id.strip_prefix("gog_").unwrap_or(old_id))
            ),
        ),
        "manual" => ("manual", old_id.to_owned()),
        _ => ("legacy", old_id.to_owned()),
    }
}

fn decode_legacy_component(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).unwrap_or("");
            if let Ok(byte) = u8::from_str_radix(hex, 16) {
                decoded.push(byte);
                index += 3;
                continue;
            }
        }
        decoded.push(bytes[index]);
        index += 1;
    }
    String::from_utf8(decoded).unwrap_or_else(|_| value.to_owned())
}

fn backfill_gcc_ids(transaction: &Transaction<'_>) -> Result<()> {
    let mut statement = transaction
        .prepare(
            "SELECT g.id, g.gcc_id, e.provider_id, e.external_id
             FROM games g LEFT JOIN external_game_ids e ON e.game_id = g.id
             ORDER BY g.id, e.provider_id, e.external_id",
        )
        .map_err(database_error)?;
    let rows = statement
        .query_map([], |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, Option<String>>(1)?,
                row.get::<_, Option<String>>(2)?,
                row.get::<_, Option<String>>(3)?,
            ))
        })
        .map_err(database_error)?
        .collect::<std::result::Result<Vec<_>, _>>()
        .map_err(database_error)?;
    drop(statement);
    let mut assigned = HashSet::new();
    for (row_id, current, provider, external_id) in rows {
        if current.is_some() || !assigned.insert(row_id) {
            continue;
        }
        let game_id = if let (Some(provider), Some(external_id)) = (provider, external_id) {
            let provider = parse_provider(&provider)?;
            GameId::for_provider_game(&ProviderGameId::new(provider, external_id))
        } else {
            GameId::new()
        };
        transaction
            .execute(
                "UPDATE games SET gcc_id = ?1 WHERE id = ?2",
                params![game_id.to_string(), row_id],
            )
            .map_err(database_error)?;
    }
    Ok(())
}

fn parse_provider(provider: &str) -> Result<ProviderId> {
    match provider {
        "steam" => Ok(ProviderId::Steam),
        "epic" => Ok(ProviderId::Epic),
        "heroic" => Ok(ProviderId::Heroic),
        "ubisoft" => Ok(ProviderId::Ubisoft),
        "battlenet" => Ok(ProviderId::BattleNet),
        "ea" => Ok(ProviderId::Ea),
        "riot" => Ok(ProviderId::Riot),
        "xbox" => Ok(ProviderId::Xbox),
        "amazon" => Ok(ProviderId::Amazon),
        "itch" => Ok(ProviderId::Itch),
        "manual" => Ok(ProviderId::Manual),
        "legacy" => Err(GccError::Database(
            "Legacy game identity could not be mapped to a provider.".into(),
        )),
        value => Err(GccError::Database(format!("Unknown provider '{value}'."))),
    }
}

fn parse_platform(platform: &str) -> Result<PlatformId> {
    match platform {
        "steam" => Ok(PlatformId::Steam),
        "heroic" => Ok(PlatformId::Heroic),
        "epic" => Ok(PlatformId::Epic),
        "gog" => Ok(PlatformId::Gog),
        "ubisoft" => Ok(PlatformId::Ubisoft),
        "battlenet" => Ok(PlatformId::BattleNet),
        "ea" => Ok(PlatformId::Ea),
        "riot" => Ok(PlatformId::Riot),
        "xbox" => Ok(PlatformId::Xbox),
        "amazon" => Ok(PlatformId::Amazon),
        "itch" => Ok(PlatformId::Itch),
        "manual" => Ok(PlatformId::Manual),
        value => Err(GccError::Database(format!("Unknown platform '{value}'."))),
    }
}

fn legacy_launch_action(path: String) -> LaunchAction {
    if path.contains("://") {
        LaunchAction::StoreUri { uri: path }
    } else {
        LaunchAction::Executable { path }
    }
}

fn session_status_str(status: GameSessionStatus) -> &'static str {
    match status {
        GameSessionStatus::Requested => "requested",
        GameSessionStatus::ClientHandoff => "client_handoff",
        GameSessionStatus::Running => "running",
        GameSessionStatus::Exited => "exited",
        GameSessionStatus::Failed => "failed",
    }
}

fn parse_session_status(status: &str) -> Result<GameSessionStatus> {
    match status {
        "requested" => Ok(GameSessionStatus::Requested),
        "client_handoff" => Ok(GameSessionStatus::ClientHandoff),
        "running" => Ok(GameSessionStatus::Running),
        "exited" => Ok(GameSessionStatus::Exited),
        "failed" => Ok(GameSessionStatus::Failed),
        value => Err(GccError::Database(format!(
            "Unknown session status '{value}'."
        ))),
    }
}

pub fn timestamp_now() -> String {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        .to_string()
}

fn database_error(error: rusqlite::Error) -> GccError {
    GccError::Database(error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use gcc_core::{GameMetadata, ProviderCapabilities};

    fn game(title: &str, external_id: &str) -> GameEntry {
        let provider_game_id = ProviderGameId::new(ProviderId::Steam, external_id);
        GameEntry {
            id: GameId::for_provider_game(&provider_game_id),
            provider_game_id,
            title: title.into(),
            platform: PlatformId::Steam,
            launcher: Some("Steam".into()),
            launch_action: LaunchAction::StoreUri {
                uri: format!("steam://rungameid/{external_id}"),
            },
            install_directory: Some("C:/Games/Test".into()),
            launch_arguments: vec!["-windowed".into()],
            target: ExecutionTarget::NativeWindows,
            is_favorite: false,
            is_installed: true,
            legacy_ids: vec![format!("steam_{external_id}")],
            metadata: GameMetadata::default(),
        }
    }

    #[test]
    fn relinking_manual_games_preserves_identity_and_rejects_collisions() {
        let mut db = LocalDatabase::new();
        let manual = |name: &str, path: &str| {
            let mut entry = game(name, path);
            entry.provider_game_id = ProviderGameId::new(ProviderId::Manual, path);
            entry.id = GameId::for_provider_game(&entry.provider_game_id);
            entry.platform = PlatformId::Manual;
            entry.launch_action = LaunchAction::Executable { path: path.into() };
            entry
        };
        let first = manual("First", "old.exe");
        let second = manual("Second", "other.exe");
        db.sync_discovered_games(&[first.clone(), second.clone()], &[ProviderId::Manual])
            .unwrap();
        db.set_favorite(&first.id, true).unwrap();
        assert!(db.relink_manual_game(&first.id, &second).is_err());
        let replacement = manual("First", "new.exe");
        db.relink_manual_game(&first.id, &replacement).unwrap();
        let saved = db
            .get_all_games()
            .unwrap()
            .into_iter()
            .find(|g| g.id == first.id)
            .unwrap();
        assert!(saved.is_favorite);
        assert_eq!(saved.provider_game_id.external_id, "new.exe");
        assert_eq!(saved.launch_action, replacement.launch_action);
        let store = game("Store", "123");
        db.sync_discovered_games(&[store.clone()], &[ProviderId::Steam])
            .unwrap();
        assert!(db.relink_manual_game(&store.id, &replacement).is_err());
    }

    #[test]
    fn game_profile_persists_and_rejects_store_arguments() {
        let mut db = LocalDatabase::new();
        let mut entry = game("Example", "42");
        entry.launch_arguments.clear();
        db.sync_discovered_games(&[entry.clone()], &[ProviderId::Steam])
            .unwrap();
        let mut profile = db.get_game_profile(&entry.id).unwrap();
        profile.hud_corner = "bottom-left".into();
        profile.hud_scale = 125;
        profile.recording_quality = "ultra".into();
        db.save_game_profile(&entry.id, &profile).unwrap();
        db.sync_discovered_games(&[entry.clone()], &[ProviderId::Steam])
            .unwrap();
        let saved = db.get_game_profile(&entry.id).unwrap();
        assert_eq!(saved.hud_corner, "bottom-left");
        assert_eq!(saved.hud_scale, 125);
        assert_eq!(saved.recording_quality, "ultra");
        profile.launch_arguments = vec!["--unsafe-for-store".into()];
        assert!(db.save_game_profile(&entry.id, &profile).is_err());
        assert_eq!(db.get_game_profile(&entry.id).unwrap().hud_scale, 125);
    }

    #[test]
    fn selected_cover_survives_provider_rescan() {
        let mut db = LocalDatabase::new();
        let mut entry = game("Example", "42");
        db.sync_discovered_games(&[entry.clone()], &[ProviderId::Steam])
            .unwrap();
        db.set_cover_art(&entry.id, "https://example.com/custom.jpg")
            .unwrap();
        entry.metadata.cover_art = Some("https://example.com/provider.jpg".into());
        db.sync_discovered_games(&[entry], &[ProviderId::Steam])
            .unwrap();
        assert_eq!(
            db.get_all_games().unwrap()[0].metadata.cover_art.as_deref(),
            Some("https://example.com/custom.jpg")
        );
    }

    #[test]
    fn enrichment_preserves_custom_cover_and_survives_rescan() {
        let mut db = LocalDatabase::new();
        let entry = game("Example", "42");
        db.sync_discovered_games(&[entry.clone()], &[ProviderId::Steam])
            .unwrap();
        db.set_cover_art(&entry.id, "https://example.com/custom.jpg")
            .unwrap();
        db.save_enriched_metadata(
            &entry.id,
            GameMetadata {
                cover_art: Some("https://example.com/store.jpg".into()),
                description: Some("Store description".into()),
                genres: vec!["Action".into()],
                source: Some("Steam Store".into()),
                ..Default::default()
            },
        )
        .unwrap();
        db.sync_discovered_games(&[entry], &[ProviderId::Steam])
            .unwrap();
        let metadata = &db.get_all_games().unwrap()[0].metadata;
        assert_eq!(
            metadata.cover_art.as_deref(),
            Some("https://example.com/custom.jpg")
        );
        assert_eq!(metadata.description.as_deref(), Some("Store description"));
        assert_eq!(metadata.genres, vec!["Action"]);
    }

    #[test]
    fn collections_persist_members_and_roll_back_invalid_updates() {
        let mut db = LocalDatabase::new();
        let a = game("A", "1");
        let b = game("B", "2");
        db.sync_discovered_games(&[a.clone(), b.clone()], &[ProviderId::Steam])
            .unwrap();
        let id = db
            .save_collection(None, " Favorites ", &[a.id.to_string(), a.id.to_string()])
            .unwrap();
        assert_eq!(db.list_collections().unwrap()[0].game_ids.len(), 1);
        assert!(db
            .save_collection(Some(id), "Changed", &["missing".into()])
            .is_err());
        let saved = db.list_collections().unwrap();
        assert_eq!(saved[0].name, "Favorites");
        assert_eq!(saved[0].game_ids, vec![a.id.to_string()]);
        db.save_collection(Some(id), "Co-op", &[a.id.to_string(), b.id.to_string()])
            .unwrap();
        assert_eq!(db.list_collections().unwrap()[0].game_ids.len(), 2);
        assert!(db.save_collection(None, "co-op", &[]).is_err());
        db.delete_collection(id).unwrap();
        assert!(db.list_collections().unwrap().is_empty());
    }

    #[test]
    fn fresh_database_creates_the_full_milestone_a_schema() {
        let db = LocalDatabase::open_in_memory().unwrap();
        for table in [
            "games",
            "external_game_ids",
            "installations",
            "launch_configs",
            "game_profiles",
            "artwork_cache",
            "session_records",
            "compatibility_records",
            "legacy_game_ids",
            "provider_scan_state",
            "performance_benchmarks",
            "game_artwork_overrides",
            "hidden_games",
        ] {
            let exists = db
                .connection
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)",
                    [table],
                    |row| row.get::<_, bool>(0),
                )
                .unwrap();
            assert!(exists, "missing migrated table {table}");
        }
    }

    #[test]
    fn custom_art_and_hidden_games_survive_rescans_without_losing_history() {
        let mut db = LocalDatabase::open_in_memory().unwrap();
        let entry = game("Example", "42");
        db.sync_discovered_games(&[entry.clone()], &[ProviderId::Steam])
            .unwrap();
        let session = GameSessionRecord {
            id: GameId::new().as_uuid(),
            game_id: entry.id.clone(),
            status: GameSessionStatus::Exited,
            started_at: timestamp_now(),
            ended_at: Some(timestamp_now()),
            playtime_seconds: 60,
            process_pid: None,
            details: serde_json::json!({}),
        };
        db.insert_session(&session).unwrap();
        db.set_artwork_override(&entry.id, "cover", Some("onyx-artwork:abc"))
            .unwrap();
        db.set_artwork_override(&entry.id, "background", Some("https://example.com/bg.jpg"))
            .unwrap();
        db.set_game_hidden(&entry.id, true).unwrap();
        db.sync_discovered_games(&[entry.clone()], &[ProviderId::Steam])
            .unwrap();
        let saved = db.get_all_games().unwrap().remove(0);
        assert_eq!(
            saved.metadata.cover_art.as_deref(),
            Some("onyx-artwork:abc")
        );
        assert!(saved.metadata.cover_is_custom);
        assert_eq!(
            saved.metadata.background_art.as_deref(),
            Some("https://example.com/bg.jpg")
        );
        assert_eq!(db.hidden_game_ids().unwrap(), vec![entry.id.to_string()]);
        assert_eq!(
            db.get_sessions(Some(&entry.id)).unwrap()[0].playtime_seconds,
            60
        );
        db.set_game_hidden(&entry.id, false).unwrap();
        db.set_artwork_override(&entry.id, "cover", None).unwrap();
        assert!(db.hidden_game_ids().unwrap().is_empty());
        assert!(db.get_all_games().unwrap()[0].metadata.cover_art.is_none());
        assert!(db.set_artwork_override(&entry.id, "unknown", None).is_err());
    }

    #[test]
    fn benchmark_history_links_to_game_sessions() {
        let mut db = LocalDatabase::open_in_memory().unwrap();
        let game = game("Benchmark fixture", "benchmark-1");
        db.sync_discovered_games(&[game.clone()], &[ProviderId::Steam])
            .unwrap();
        let session = GameSessionRecord {
            id: GameId::new().as_uuid(),
            game_id: game.id,
            status: GameSessionStatus::Exited,
            started_at: timestamp_now(),
            ended_at: Some(timestamp_now()),
            playtime_seconds: 30,
            process_pid: Some(1234),
            details: serde_json::json!({}),
        };
        db.insert_session(&session).unwrap();
        db.save_benchmark(session.id, &serde_json::json!({"average_fps": 60.0}))
            .unwrap();
        let history = db.benchmark_history().unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(
            db.game_benchmark_history(Some(&session.game_id))
                .unwrap()
                .len(),
            1
        );
        assert!(db
            .game_benchmark_history(Some(&GameId::new()))
            .unwrap()
            .is_empty());
        assert_eq!(history[0]["title"], "Benchmark fixture");
        assert_eq!(history[0]["metrics"]["average_fps"], 60.0);
        assert!(db
            .save_benchmark(uuid::Uuid::new_v4(), &serde_json::json!({}))
            .is_err());
    }

    #[test]
    fn provider_scan_state_persists_errors_and_successes() {
        let mut db = LocalDatabase::open_in_memory().unwrap();
        assert!(db.needs_initial_scan().unwrap());
        let failed = LibraryScanResult {
            games: vec![],
            provider_capabilities: vec![gcc_core::ProviderReport {
                provider: ProviderId::Steam,
                capabilities: ProviderCapabilities::default(),
            }],
            scanned_providers: vec![],
            provider_errors: vec![ProviderScanError {
                provider: ProviderId::Steam,
                message: "fixture access error".into(),
            }],
        };
        db.record_provider_scan(&failed).unwrap();
        assert!(!db.needs_initial_scan().unwrap());
        assert_eq!(
            db.get_provider_scan_errors().unwrap()[0].message,
            "fixture access error"
        );
        assert!(db.get_scanned_providers().unwrap().is_empty());

        let recovered = LibraryScanResult {
            scanned_providers: vec![ProviderId::Steam],
            provider_errors: vec![],
            ..failed
        };
        db.record_provider_scan(&recovered).unwrap();
        assert!(db.get_provider_scan_errors().unwrap().is_empty());
        assert_eq!(db.get_scanned_providers().unwrap(), vec![ProviderId::Steam]);
    }

    #[test]
    fn direct_process_sessions_persist_running_exit_and_playtime() {
        let mut db = LocalDatabase::open_in_memory().unwrap();
        let game = game("Session fixture", "session-1");
        db.sync_discovered_games(&[game.clone()], &[ProviderId::Steam])
            .unwrap();
        let mut session = GameSessionRecord {
            id: GameId::new().as_uuid(),
            game_id: game.id,
            status: GameSessionStatus::Requested,
            started_at: timestamp_now(),
            ended_at: None,
            playtime_seconds: 0,
            process_pid: None,
            details: serde_json::json!({}),
        };
        db.insert_session(&session).unwrap();
        session.status = GameSessionStatus::Running;
        session.process_pid = Some(9876);
        db.insert_session(&session).unwrap();
        let previous = session.details.clone();
        session.details = serde_json::json!({ "tracking_owner_pid": 42 });
        assert!(db.claim_running_session(&session, &previous).unwrap());
        assert!(!db.claim_running_session(&session, &previous).unwrap());
        session.status = GameSessionStatus::Exited;
        session.ended_at = Some(timestamp_now());
        session.playtime_seconds = 61;
        session.details = serde_json::json!({ "exit_code": 0 });
        db.insert_session(&session).unwrap();

        let history = db.get_sessions(Some(&session.game_id)).unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].status, GameSessionStatus::Exited);
        assert_eq!(history[0].playtime_seconds, 61);
        assert_eq!(history[0].process_pid, Some(9876));
        assert_eq!(db.get_sessions(None).unwrap().len(), 1);
    }

    #[test]
    fn unverified_store_handoff_is_persisted_without_a_fake_process() {
        let mut db = LocalDatabase::open_in_memory().unwrap();
        let game = game("Unverified handoff fixture", "session-unverified");
        db.sync_discovered_games(&[game.clone()], &[ProviderId::Steam])
            .unwrap();
        let session = GameSessionRecord {
            id: GameId::new().as_uuid(),
            game_id: game.id,
            status: GameSessionStatus::ClientHandoff,
            started_at: timestamp_now(),
            ended_at: Some(timestamp_now()),
            playtime_seconds: 0,
            process_pid: None,
            details: serde_json::json!({
                "verification": "unverified",
                "reason": "No candidate process appeared."
            }),
        };
        db.insert_session(&session).unwrap();

        let stored = db.get_sessions(Some(&session.game_id)).unwrap();
        assert_eq!(stored.len(), 1);
        assert_eq!(stored[0].status, GameSessionStatus::ClientHandoff);
        assert_eq!(stored[0].process_pid, None);
        assert_eq!(stored[0].details["verification"], "unverified");
    }

    #[test]
    fn migration_preserves_legacy_rows_and_adds_stable_gcc_identity() {
        let connection = Connection::open_in_memory().unwrap();
        connection.execute_batch(
            "CREATE TABLE schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
             INSERT INTO schema_migrations(version) VALUES(1);
             CREATE TABLE platforms(id TEXT PRIMARY KEY, display_name TEXT NOT NULL);
             CREATE TABLE games(id INTEGER PRIMARY KEY, title TEXT NOT NULL, is_favorite INTEGER NOT NULL DEFAULT 0, banner_image TEXT);
             CREATE TABLE external_game_ids(game_id INTEGER NOT NULL, platform_id TEXT NOT NULL, external_id TEXT NOT NULL, PRIMARY KEY(platform_id, external_id), UNIQUE(game_id, platform_id));
             CREATE TABLE installations(game_id INTEGER NOT NULL, platform_id TEXT NOT NULL, install_directory TEXT, executable_path TEXT, PRIMARY KEY(game_id, platform_id));
             CREATE TABLE launch_configs(game_id INTEGER NOT NULL, platform_id TEXT NOT NULL, launcher TEXT, launch_arguments TEXT NOT NULL DEFAULT '[]', execution_target TEXT NOT NULL, PRIMARY KEY(game_id, platform_id));
             INSERT INTO platforms VALUES('steam', 'Steam');
             INSERT INTO games(id, title, is_favorite) VALUES(7, 'Legacy', 1);
             INSERT INTO external_game_ids VALUES(7, 'steam', 'steam_123');
             INSERT INTO installations VALUES(7, 'steam', 'C:/Games/Legacy', 'steam://rungameid/123');
             INSERT INTO launch_configs VALUES(7, 'steam', 'Steam', '[\"-foo\"]', '\"native_windows\"');",
        ).unwrap();
        let db = LocalDatabase::initialize(connection).unwrap();
        let games = db.get_all_games().unwrap();
        assert_eq!(games.len(), 1);
        assert_eq!(
            games[0].id,
            GameId::for_provider_game(&ProviderGameId::new(ProviderId::Steam, "123"))
        );
        assert!(games[0].is_favorite);
        assert_eq!(games[0].launch_arguments, vec!["-foo"]);
        assert_eq!(
            db.get_legacy_ids(&games[0].id.to_string()).unwrap(),
            vec!["steam_123"]
        );
        db.set_favorite(&games[0].id, false).unwrap();
        assert!(db
            .migrate_legacy_favorites(&["steam_123".into()])
            .unwrap()
            .is_empty());
        assert_eq!(
            db.migrate_legacy_favorites(&["not-found-yet".into()])
                .unwrap(),
            vec!["not-found-yet"]
        );
        assert!(db.get_all_games().unwrap()[0].is_favorite);
    }

    #[test]
    fn compatibility_records_round_trip_and_update() {
        let mut db = LocalDatabase::new();
        let game = game("Example", "42");
        db.sync_discovered_games(&[game.clone()], &[ProviderId::Steam])
            .unwrap();
        assert!(db.get_compatibility(&game.id).unwrap().is_empty());
        let mut record = CompatibilityRecord {
            game_id: game.id.clone(),
            platform: "Linux / Proton".into(),
            status: "Gold".into(),
            source: "ProtonDB".into(),
            source_url: Some("https://www.protondb.com/app/42".into()),
            checked_at: timestamp_now(),
        };
        db.upsert_compatibility(&record).unwrap();
        record.status = "Silver".into();
        db.upsert_compatibility(&record).unwrap();
        let rows = db.get_compatibility(&game.id).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].status, "Silver");
    }

    #[test]
    fn rescan_preserves_favorite_and_stable_id_and_records_state() {
        let mut db = LocalDatabase::new();
        let first = game("Example", "42");
        db.sync_discovered_games(&[first.clone()], &[ProviderId::Steam])
            .unwrap();
        db.set_favorite(&first.id, true).unwrap();
        db.set_launch_arguments(&first.id, &["-persist".into()])
            .unwrap();
        let mut renamed = first.clone();
        renamed.title = "Example Renamed".into();
        renamed.is_installed = false;
        db.sync_discovered_games(&[renamed], &[ProviderId::Steam])
            .unwrap();
        let found = db.get_all_games().unwrap().remove(0);
        assert_eq!(found.id, first.id);
        assert_eq!(found.title, "Example Renamed");
        assert!(found.is_favorite);
        assert!(!found.is_installed);
        assert_eq!(
            db.get_all_games().unwrap()[0].launch_arguments,
            vec!["-persist"]
        );
    }

    #[test]
    fn synchronization_deduplicates_provider_identity_but_keeps_same_title_games_separate() {
        let mut db = LocalDatabase::new();
        let first = game("Shared title", "same-provider-id");
        let mut duplicate = first.clone();
        duplicate.title = "Renamed shared title".into();
        let mut another_game = game("Shared title", "different-provider-id");
        db.sync_discovered_games(
            &[first.clone(), duplicate, another_game.clone()],
            &[ProviderId::Steam],
        )
        .unwrap();
        let games = db.get_all_games().unwrap();
        assert_eq!(games.len(), 2);
        assert!(games
            .iter()
            .any(|entry| entry.id == first.id && entry.title == "Renamed shared title"));
        assert!(games.iter().any(|entry| entry.id == another_game.id));

        another_game.is_installed = false;
        db.sync_discovered_games(&[first, another_game], &[ProviderId::Steam])
            .unwrap();
        assert_eq!(
            db.get_all_games()
                .unwrap()
                .into_iter()
                .filter(|entry| entry.is_installed)
                .count(),
            1
        );
    }

    #[test]
    fn failed_scan_transaction_does_not_leave_a_partial_game() {
        let mut db = LocalDatabase::new();
        let first = game("First", "1");
        db.sync_discovered_games(&[first.clone()], &[ProviderId::Steam])
            .unwrap();
        let mut collision = game("Collision", "2");
        collision.id = first.id.clone();
        assert!(db
            .sync_discovered_games(&[collision], &[ProviderId::Steam])
            .is_err());
        assert_eq!(db.get_all_games().unwrap().len(), 1);
    }

    #[test]
    fn save_benchmark_and_history_round_trip() {
        let mut db = LocalDatabase::open_in_memory().unwrap();
        let game = game("Benchmark Fixture", "bench-1");
        db.sync_discovered_games(&[game.clone()], &[ProviderId::Steam])
            .unwrap();
        let session = GameSessionRecord {
            id: GameId::new().as_uuid(),
            game_id: game.id.clone(),
            status: GameSessionStatus::Running,
            started_at: timestamp_now(),
            ended_at: None,
            playtime_seconds: 60,
            process_pid: Some(4242),
            details: serde_json::json!({}),
        };
        db.insert_session(&session).unwrap();
        let metrics = serde_json::json!({
            "average_fps": 120.5,
            "low_1_percent": 92.0,
            "low_0_1_percent": 75.4,
            "stutter_count": 2,
            "samples": 600
        });
        db.save_benchmark(session.id, &metrics).unwrap();
        let history = db.benchmark_history().unwrap();
        assert_eq!(history.len(), 1);
        assert_eq!(history[0]["session_id"], session.id.to_string());
        assert_eq!(history[0]["title"], "Benchmark Fixture");
        assert_eq!(history[0]["metrics"]["average_fps"], 120.5);
    }

    #[test]
    fn music_tables_migrate_and_round_trip() {
        let mut db = LocalDatabase::open_in_memory().unwrap();
        let folder = db.add_music_folder("C:\\Music\\FLAC").unwrap();
        assert_eq!(db.list_music_folders().unwrap().len(), 1);

        let track = LocalMusicTrackRecord {
            id: "track-1".into(),
            folder_id: folder.id,
            file_path: "C:\\Music\\FLAC\\Artist\\Album\\01 - Song.flac".into(),
            title: "Song — 日本語".into(),
            artist: "Artist".into(),
            album: "Album".into(),
            duration_ms: Some(182_000),
            format: "flac".into(),
            modified_at: 1_700_000_000,
        };
        db.replace_folder_tracks(folder.id, &[track.clone()])
            .unwrap();
        assert_eq!(db.list_local_music_tracks(None).unwrap().len(), 1);
        assert_eq!(db.list_local_music_tracks(Some("日本語")).unwrap().len(), 1);
        assert_eq!(
            db.get_local_music_track_path("track-1").unwrap(),
            Some(track.file_path.clone())
        );

        let playlist = db.create_music_playlist("Chill Gaming", "local").unwrap();
        db.add_track_to_playlist(
            playlist.id,
            "local",
            "track-1",
            "Song — 日本語",
            "Artist",
            "Album",
            Some(182_000),
        )
        .unwrap();
        let playlists = db.list_music_playlists().unwrap();
        assert_eq!(playlists.len(), 1);
        assert_eq!(playlists[0].items.len(), 1);

        db.remove_playlist_item(playlist.id, 0).unwrap();
        assert!(db.list_music_playlists().unwrap()[0].items.is_empty());

        db.remove_music_folder(folder.id).unwrap();
        assert!(db.list_local_music_tracks(None).unwrap().is_empty());
    }
}
