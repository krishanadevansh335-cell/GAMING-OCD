use crate::GameProvider;
use gcc_core::{
    ExecutionTarget, GameEntry, GameId, GameMetadata, GccError, LaunchAction, PlatformId,
    ProviderCapabilities, ProviderGameId, ProviderId, Result,
};
use std::{
    fs,
    io::Read,
    path::{Path, PathBuf},
};

#[derive(Default)]
pub struct ItchScanner {
    pub roots: Vec<PathBuf>,
}

impl GameProvider for ItchScanner {
    fn id(&self) -> ProviderId {
        ProviderId::Itch
    }
    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            discover_installed: cfg!(windows),
            launch: cfg!(windows),
            ..Default::default()
        }
    }
    fn discover_installed(&self) -> Result<Vec<GameEntry>> {
        let mut roots = self.roots.clone();
        if let Some(root) = roots.iter().find(|root| !root.is_dir()) {
            return Err(GccError::LibraryScan(format!(
                "The configured itch.io folder is unavailable: {}",
                root.display()
            )));
        }
        #[cfg(windows)]
        if let Some(data) = std::env::var_os("APPDATA") {
            roots.push(PathBuf::from(data).join("itch").join("apps"));
        }
        let mut seen = std::collections::HashSet::new();
        let mut games = Vec::new();
        for root in roots {
            let entries = match fs::read_dir(&root) {
                Ok(entries) => entries,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
                Err(e) => return Err(e.into()),
            };
            if let Some(game) = read_receipt(&root)? {
                if seen.insert(game.provider_game_id.external_id.clone()) {
                    games.push(game);
                }
            }
            for entry in entries {
                let entry = entry?;
                if !entry.file_type()?.is_dir() {
                    continue;
                }
                if let Some(game) = read_receipt(&entry.path())? {
                    if seen.insert(game.provider_game_id.external_id.clone()) {
                        games.push(game);
                    }
                }
            }
        }
        games.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
        Ok(games)
    }
}

fn read_receipt(directory: &Path) -> Result<Option<GameEntry>> {
    let receipt = directory.join(".itch").join("receipt.json.gz");
    let file = match fs::File::open(&receipt) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    #[derive(serde::Deserialize)]
    struct Receipt {
        game: Option<ReceiptGame>,
    }
    #[derive(serde::Deserialize)]
    struct ReceiptGame {
        id: Option<u64>,
        title: Option<String>,
    }
    // Ignore large file lists while bounding decompressed input.
    let reader = flate2::read::GzDecoder::new(file).take(64 * 1024 * 1024);
    let value: Receipt = serde_json::from_reader(reader).map_err(|e| {
        GccError::LibraryScan(format!(
            "Could not read itch.io receipt {}: {e}",
            receipt.display()
        ))
    })?;
    let Some(game) = value.game else {
        return Ok(None);
    };
    let Some(id) = game.id.filter(|id| *id > 0) else {
        return Ok(None);
    };
    let fallback = directory
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("itch.io game")
        .replace(['-', '_'], " ");
    let title = game
        .title
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(&fallback)
        .trim()
        .to_owned();
    let provider_game_id = ProviderGameId::new(ProviderId::Itch, id.to_string());
    Ok(Some(GameEntry {
        id: GameId::for_provider_game(&provider_game_id),
        provider_game_id,
        title,
        platform: PlatformId::Itch,
        launcher: Some("itch.io".into()),
        launch_action: LaunchAction::StoreUri {
            uri: format!("itch://install?game_id={id}&launch"),
        },
        install_directory: Some(directory.to_string_lossy().into_owned()),
        launch_arguments: vec![],
        target: if cfg!(windows) {
            ExecutionTarget::NativeWindows
        } else {
            ExecutionTarget::NativeLinux
        },
        is_favorite: false,
        is_installed: true,
        legacy_ids: vec![],
        metadata: GameMetadata::default(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    #[test]
    fn scans_receipts_and_skips_unrelated_folders() {
        let root = std::env::temp_dir().join(format!("onyx-itch-{}", GameId::new()));
        let game = root.join("sample-game");
        fs::create_dir_all(game.join(".itch")).unwrap();
        fs::create_dir_all(root.join("other")).unwrap();
        let file = fs::File::create(game.join(".itch/receipt.json.gz")).unwrap();
        let mut gzip = flate2::write::GzEncoder::new(file, flate2::Compression::default());
        gzip.write_all(br#"{"game":{"id":12345,"title":"Sample Game"}}"#)
            .unwrap();
        gzip.finish().unwrap();
        let games = ItchScanner {
            roots: vec![root.clone()],
        }
        .discover_installed()
        .unwrap();
        let found = games
            .iter()
            .find(|g| g.provider_game_id.external_id == "12345")
            .unwrap();
        assert_eq!(found.title, "Sample Game");
        assert_eq!(
            found.launch_action,
            LaunchAction::StoreUri {
                uri: "itch://install?game_id=12345&launch".into()
            }
        );
        fs::remove_dir_all(root).unwrap();
    }
}
