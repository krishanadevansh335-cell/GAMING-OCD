use gcc_core::{GameEntry, GameId, LaunchAction, ProviderId};
use gcc_library::ManualProvider;
use serde::Serialize;
use std::path::Path;
use tauri_plugin_opener::OpenerExt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
enum HealthStatus {
    Healthy,
    Attention,
    Broken,
    NotInstalled,
    Unknown,
}

#[derive(Debug, Serialize)]
pub struct GameHealth {
    id: GameId,
    title: String,
    status: HealthStatus,
    reason: String,
    can_relink: bool,
    can_request_steam_verify: bool,
    provider: ProviderId,
}

fn path_status(path: &Path, directory: bool) -> HealthStatus {
    match std::fs::metadata(path) {
        Ok(meta) if (directory && meta.is_dir()) || (!directory && meta.is_file()) => {
            HealthStatus::Healthy
        }
        Ok(_) => HealthStatus::Broken,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => HealthStatus::Broken,
        Err(_) => HealthStatus::Unknown,
    }
}

fn steam_manifest_health(directory: &Path, app_id: &str) -> (HealthStatus, String) {
    use std::io::Read;
    if app_id.is_empty() || app_id.len() > 10 || !app_id.bytes().all(|b| b.is_ascii_digit()) {
        return (HealthStatus::Unknown, "The Steam app ID is invalid.".into());
    }
    let steamapps = directory
        .parent()
        .filter(|p| {
            p.file_name()
                .is_some_and(|n| n.eq_ignore_ascii_case("common"))
        })
        .and_then(Path::parent);
    let Some(steamapps) = steamapps else {
        return (
            HealthStatus::Attention,
            "The Steam library location could not be identified. Rescan Steam.".into(),
        );
    };
    let file = match std::fs::File::open(steamapps.join(format!("appmanifest_{app_id}.acf"))) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            return (
                HealthStatus::Attention,
                "Steam's installation manifest is missing. Rescan or repair in Steam.".into(),
            )
        }
        Err(_) => {
            return (
                HealthStatus::Unknown,
                "Steam's installation manifest could not be read.".into(),
            )
        }
    };
    let mut content = String::new();
    if file.take(1_048_577).read_to_string(&mut content).is_err() || content.len() > 1_048_576 {
        return (
            HealthStatus::Unknown,
            "Steam's installation manifest could not be read safely.".into(),
        );
    }
    let flags = content.lines().find_map(|line| {
        let fields: Vec<_> = line.split('"').collect();
        if fields
            .get(1)
            .is_some_and(|key| key.eq_ignore_ascii_case("StateFlags"))
        {
            fields.get(3)?.parse::<u32>().ok()
        } else {
            None
        }
    });
    match flags {
        Some(4) => (HealthStatus::Healthy, "Steam reports the installation is present. File integrity has not been verified.".into()),
        Some(_) => (HealthStatus::Attention, "Steam reports an incomplete or changing installation. Check its downloads or repair status.".into()),
        None => (HealthStatus::Unknown, "Steam's installation state could not be read.".into()),
    }
}

fn inspect(game: &GameEntry) -> GameHealth {
    let provider = game.provider_game_id.provider;
    let (status, reason) = if !game.is_installed && game.install_directory.is_none() {
        (
            HealthStatus::NotInstalled,
            "No installation is registered with the launcher.".into(),
        )
    } else if matches!(&game.launch_action, LaunchAction::XboxApp { .. }) {
        (HealthStatus::Healthy, "Windows reported this game as registered during the last scan. Rescan to refresh its status.".into())
    } else if let LaunchAction::RiotClient { path, .. } = &game.launch_action {
        match path_status(Path::new(path), false) {
            HealthStatus::Healthy if game.install_directory.as_deref().is_some_and(|dir| Path::new(dir).is_dir()) =>
                (HealthStatus::Healthy, "Riot Client and the game folder are present.".into()),
            HealthStatus::Unknown => (HealthStatus::Unknown, "Riot Client could not be inspected.".into()),
            _ => (HealthStatus::Broken, "Riot Client or the game folder is missing. Rescan after repairing the installation.".into()),
        }
    } else if let LaunchAction::Executable { path } = &game.launch_action {
        match path_status(Path::new(path), false) {
            HealthStatus::Healthy => (HealthStatus::Healthy, "Game executable is present.".into()),
            HealthStatus::Broken => (
                HealthStatus::Broken,
                "The game executable is missing or is not a file.".into(),
            ),
            _ => (
                HealthStatus::Unknown,
                "The game executable could not be inspected.".into(),
            ),
        }
    } else if let Some(directory) = game.install_directory.as_deref() {
        match path_status(Path::new(directory), true) {
            HealthStatus::Healthy if !game.is_installed => (HealthStatus::Attention, "The folder exists but the store has not marked it installed. Rescan or repair in the store client.".into()),
            HealthStatus::Healthy if provider == ProviderId::Steam => steam_manifest_health(Path::new(directory), &game.provider_game_id.external_id),
            HealthStatus::Healthy => (HealthStatus::Healthy, "Installation folder is present. File integrity has not been verified.".into()),
            HealthStatus::Broken => (HealthStatus::Broken, "The installation folder is missing.".into()),
            _ => (HealthStatus::Unknown, "The installation folder could not be inspected.".into()),
        }
    } else {
        (
            HealthStatus::Unknown,
            "The launcher has not provided an installation path.".into(),
        )
    };
    let valid_steam_id = !game.provider_game_id.external_id.is_empty()
        && game.provider_game_id.external_id.len() <= 10
        && game
            .provider_game_id
            .external_id
            .bytes()
            .all(|b| b.is_ascii_digit());
    GameHealth {
        id: game.id.clone(),
        title: game.title.clone(),
        status,
        reason,
        provider,
        can_relink: provider == ProviderId::Manual,
        can_request_steam_verify: provider == ProviderId::Steam
            && valid_steam_id
            && game.is_installed,
    }
}

fn game_for_id(app: &tauri::AppHandle, id: &GameId) -> Result<GameEntry, String> {
    super::games::database_for_app(app)?
        .get_all_games()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|game| &game.id == id)
        .ok_or_else(|| "Game not found.".into())
}

#[tauri::command]
pub fn check_game_health(app: tauri::AppHandle) -> Result<Vec<GameHealth>, String> {
    let db = super::games::database_for_app(&app)?;
    let hidden = db.hidden_game_ids().map_err(|e| e.to_string())?;
    Ok(db
        .get_all_games()
        .map_err(|e| e.to_string())?
        .iter()
        .filter(|game| !hidden.contains(&game.id.to_string()))
        .map(inspect)
        .collect())
}

#[tauri::command]
pub fn relink_game(app: tauri::AppHandle, id: GameId, path: String) -> Result<(), String> {
    let game = game_for_id(&app, &id)?;
    if game.provider_game_id.provider != ProviderId::Manual {
        return Err("Store-managed games must be repaired through their store client.".into());
    }
    let path = Path::new(path.trim())
        .canonicalize()
        .map_err(|_| "The selected executable was not found or cannot be accessed.")?;
    let replacement = ManualProvider
        .import(&path, Some(&game.title))
        .map_err(|e| e.to_string())?;
    super::games::database_for_app(&app)?
        .relink_manual_game(&id, &replacement)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn request_steam_verify(app: tauri::AppHandle, id: GameId) -> Result<(), String> {
    let game = game_for_id(&app, &id)?;
    if !inspect(&game).can_request_steam_verify {
        return Err("This game does not have an installed Steam identity.".into());
    }
    app.opener()
        .open_url(
            format!("steam://validate/{}", game.provider_game_id.external_id),
            None::<&str>,
        )
        .map_err(|e| format!("Could not request verification from Steam: {e}"))
}

#[tauri::command]
pub fn open_steam_library(app: tauri::AppHandle) -> Result<(), String> {
    app.opener()
        .open_url("steam://open/games", None::<&str>)
        .map_err(|e| format!("Could not open Steam: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_real_paths_and_distinguishes_uninstalled_games() {
        let root = std::env::temp_dir().join(format!("onyx-health-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let exe = root.join("game.exe");
        std::fs::write(&exe, b"test fixture").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        let mut game = ManualProvider.import(&exe, Some("Test")).unwrap();
        assert_eq!(inspect(&game).status, HealthStatus::Healthy);
        assert!(inspect(&game).can_relink);
        std::fs::remove_file(&exe).unwrap();
        assert_eq!(inspect(&game).status, HealthStatus::Broken);
        game.launch_action = LaunchAction::StoreUri {
            uri: "steam://rungameid/123".into(),
        };
        game.provider_game_id.provider = ProviderId::Steam;
        game.provider_game_id.external_id = "123".into();
        assert_eq!(inspect(&game).status, HealthStatus::Attention);
        game.is_installed = false;
        assert_eq!(inspect(&game).status, HealthStatus::Attention);
        game.install_directory = None;
        assert_eq!(inspect(&game).status, HealthStatus::NotInstalled);
        game.is_installed = true;
        assert_eq!(inspect(&game).status, HealthStatus::Unknown);
        std::fs::remove_dir(root).unwrap();
    }

    #[test]
    fn steam_manifest_distinguishes_complete_and_pending_installs() {
        let root = std::env::temp_dir().join(format!("onyx-manifest-{}", uuid::Uuid::new_v4()));
        let directory = root.join("common").join("Game");
        std::fs::create_dir_all(&directory).unwrap();
        let manifest = root.join("appmanifest_123.acf");
        assert_eq!(
            steam_manifest_health(&directory, "123").0,
            HealthStatus::Attention
        );
        std::fs::write(&manifest, "\"StateFlags\"\t\"4\"").unwrap();
        assert_eq!(
            steam_manifest_health(&directory, "123").0,
            HealthStatus::Healthy
        );
        std::fs::write(&manifest, "\"StateFlags\"\t\"6\"").unwrap();
        assert_eq!(
            steam_manifest_health(&directory, "123").0,
            HealthStatus::Attention
        );
        assert_eq!(
            steam_manifest_health(&directory, "../123").0,
            HealthStatus::Unknown
        );
        std::fs::remove_file(manifest).unwrap();
        std::fs::remove_dir(&directory).unwrap();
        std::fs::remove_dir(root.join("common")).unwrap();
        std::fs::remove_dir(root).unwrap();
    }
}
