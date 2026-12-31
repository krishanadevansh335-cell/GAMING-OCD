use crate::GameProvider;
use gcc_core::{
    ExecutionTarget, GameEntry, GameId, GameMetadata, LaunchAction, PlatformId,
    ProviderCapabilities, ProviderGameId, ProviderId, Result,
};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};

pub struct EpicScanner;
pub struct HeroicScanner;

fn read_json(path: &Path) -> Result<Option<Value>> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    };
    serde_json::from_slice(&bytes).map(Some).map_err(|error| {
        gcc_core::GccError::LibraryScan(format!("Could not parse {}: {error}", path.display()))
    })
}

fn field<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key)?.as_str().filter(|s| !s.is_empty())
}

// Only accept remote HTTPS artwork from provider metadata.
fn artwork(value: &Value) -> Option<String> {
    [
        "VaultThumbnailUrl",
        "art_cover",
        "artCover",
        "art_square",
        "artSquare",
        "image",
        "imageUrl",
    ]
    .into_iter()
    .filter_map(|key| field(value, key))
    .chain(
        value
            .get("keyImages")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter(|image| {
                matches!(
                    field(image, "type"),
                    Some("DieselGameBoxWide" | "OfferImageWide" | "Thumbnail")
                )
            })
            .filter_map(|image| field(image, "url")),
    )
    .find_map(|url| {
        if url.starts_with("https://") {
            Some(url.to_owned())
        } else if url.starts_with("//images.gog-statics.com/")
            || url.starts_with("//images.gog.com/")
        {
            Some(format!("https:{url}"))
        } else {
            None
        }
    })
}

fn store_metadata(value: &Value) -> GameMetadata {
    let cover = ["art_square", "artSquare"]
        .into_iter()
        .filter_map(|key| field(value, key))
        .find(|url| url.starts_with("https://"))
        .map(str::to_owned);
    GameMetadata {
        description: field(value, "description")
            .or_else(|| field(value, "longDescription"))
            .map(str::to_owned),
        developer: field(value, "developer").map(str::to_owned),
        publisher: field(value, "publisher").map(str::to_owned),
        release_date: field(value, "releaseDate")
            .or_else(|| field(value, "release_date"))
            .map(str::to_owned),
        genres: value
            .get("genres")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|genre| genre.as_str().or_else(|| field(genre, "name")))
            .map(str::to_owned)
            .collect(),
        cover_art: cover.or_else(|| artwork(value)),
        background_art: artwork(value),
        icon_art: ["art_logo", "artLogo", "art_icon", "artIcon"]
            .into_iter()
            .filter_map(|key| field(value, key))
            .find(|url| url.starts_with("https://"))
            .map(str::to_owned),
        ..Default::default()
    }
}

fn epic_cached_metadata(app: &str) -> Option<GameMetadata> {
    for root in heroic_config_roots() {
        let Ok(Some(cache)) = read_json(&root.join("store_cache/legendary_library.json")) else {
            continue;
        };
        if let Some(item) = cache
            .get("library")
            .and_then(Value::as_array)
            .and_then(|items| {
                items
                    .iter()
                    .find(|item| field(item, "app_name") == Some(app))
            })
        {
            return Some(store_metadata(item));
        }
    }
    None
}

fn uri_component(value: &str) -> String {
    value
        .bytes()
        .map(|b| {
            if b.is_ascii_alphanumeric() || b"-._~".contains(&b) {
                (b as char).to_string()
            } else {
                format!("%{b:02X}")
            }
        })
        .collect()
}

fn entry(
    provider: ProviderId,
    external_id: String,
    title: String,
    platform: PlatformId,
    directory: &str,
    uri: String,
    launcher: &str,
) -> GameEntry {
    let provider_game_id = ProviderGameId::new(provider, external_id);
    let legacy_ids = match provider {
        ProviderId::Epic => vec![format!("epic_{}", provider_game_id.external_id)],
        ProviderId::Heroic if provider_game_id.external_id.starts_with("epic:") => {
            vec![format!(
                "heroic_legendary_{}",
                uri_component(&provider_game_id.external_id[5..])
            )]
        }
        ProviderId::Heroic if provider_game_id.external_id.starts_with("gog:") => {
            vec![format!(
                "heroic_gog_{}",
                uri_component(&provider_game_id.external_id[4..])
            )]
        }
        _ => Vec::new(),
    };
    GameEntry {
        id: GameId::for_provider_game(&provider_game_id),
        provider_game_id,
        title,
        platform,
        launcher: Some(launcher.to_owned()),
        launch_action: LaunchAction::StoreUri { uri },
        install_directory: Some(directory.to_owned()),
        launch_arguments: vec![],
        target: if cfg!(target_os = "windows") {
            ExecutionTarget::NativeWindows
        } else {
            ExecutionTarget::Wine("Heroic".into())
        },
        is_favorite: false,
        is_installed: true,
        legacy_ids,
        metadata: GameMetadata::default(),
    }
}

fn epic_manifest(value: &Value) -> Option<GameEntry> {
    if value.get("bIsIncompleteInstall").and_then(Value::as_bool) == Some(true)
        || value.get("bIsApplication").and_then(Value::as_bool) == Some(false)
    {
        return None;
    }
    let app = field(value, "AppName")?;
    let title = field(value, "DisplayName")?;
    let directory = field(value, "InstallLocation")?;
    if !Path::new(directory).is_dir() {
        return None;
    }
    let launch_id = match (
        field(value, "CatalogNamespace"),
        field(value, "CatalogItemId"),
    ) {
        (Some(namespace), Some(catalog)) => format!("{namespace}:{catalog}:{app}"),
        _ => app.to_owned(),
    };
    let mut game = entry(
        ProviderId::Epic,
        app.to_owned(),
        title.to_owned(),
        PlatformId::Epic,
        directory,
        format!(
            "com.epicgames.launcher://apps/{}?action=launch&silent=true",
            uri_component(&launch_id)
        ),
        "Epic",
    );
    game.metadata = store_metadata(value);
    Some(game)
}

impl GameProvider for EpicScanner {
    fn id(&self) -> ProviderId {
        ProviderId::Epic
    }

    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            discover_installed: cfg!(target_os = "windows"),
            launch: cfg!(target_os = "windows"),
            ..Default::default()
        }
    }

    fn discover_installed(&self) -> Result<Vec<GameEntry>> {
        #[cfg(target_os = "windows")]
        {
            let Some(program_data) = std::env::var_os("ProgramData") else {
                return Ok(vec![]);
            };
            let manifests =
                PathBuf::from(program_data).join("Epic/EpicGamesLauncher/Data/Manifests");
            let mut games = Vec::new();
            let mut errors = Vec::new();
            let files = match fs::read_dir(manifests) {
                Ok(files) => files,
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(games),
                Err(error) => return Err(error.into()),
            };
            for file in files {
                let path = match file {
                    Ok(file) => file.path(),
                    Err(error) => {
                        errors.push(error.to_string());
                        continue;
                    }
                };
                if path
                    .extension()
                    .and_then(|s| s.to_str())
                    .is_some_and(|s| s.eq_ignore_ascii_case("item"))
                {
                    match read_json(&path) {
                        Ok(Some(value)) => {
                            if let Some(game) = epic_manifest(&value) {
                                let mut game = game;
                                if game.metadata.cover_art.is_none() {
                                    if let Some(cached) =
                                        epic_cached_metadata(&game.provider_game_id.external_id)
                                    {
                                        game.metadata = cached;
                                    }
                                }
                                games.push(game);
                            }
                        }
                        Ok(None) => {}
                        Err(error) => errors.push(format!("{}: {error}", path.display())),
                    }
                }
            }
            if !errors.is_empty() {
                let message = format!(
                    "Epic manifest scan encountered errors: {}",
                    errors.join("; ")
                );
                if games.is_empty() {
                    return Err(gcc_core::GccError::LibraryScan(message));
                }
                eprintln!("{message}");
            }
            Ok(games)
        }
        #[cfg(not(target_os = "windows"))]
        {
            Ok(vec![])
        }
    }
}

fn heroic_config_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    #[cfg(target_os = "windows")]
    if let Some(appdata) = std::env::var_os("APPDATA") {
        roots.push(PathBuf::from(appdata).join("heroic"));
    }
    #[cfg(not(target_os = "windows"))]
    if let Some(home) = std::env::var_os("HOME") {
        let home = PathBuf::from(home);
        if let Some(config) = std::env::var_os("XDG_CONFIG_HOME") {
            roots.push(PathBuf::from(config).join("heroic"));
        }
        roots.push(home.join(".config/heroic"));
        roots.push(home.join(".var/app/com.heroicgameslauncher.hgl/config/heroic"));
    }
    roots
}

fn heroic_entry(
    provider: ProviderId,
    external_id: String,
    app: &str,
    title: &str,
    directory: &str,
    runner: &str,
    platform: PlatformId,
) -> Option<GameEntry> {
    if app.is_empty() || !Path::new(directory).is_dir() {
        return None;
    }
    Some(entry(
        provider,
        external_id,
        title.to_owned(),
        platform,
        directory,
        format!(
            "heroic://launch?appName={}&runner={runner}",
            uri_component(app)
        ),
        "Heroic",
    ))
}

impl GameProvider for HeroicScanner {
    fn id(&self) -> ProviderId {
        ProviderId::Heroic
    }

    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            discover_installed: true,
            discover_owned: true,
            launch: true,
            ..Default::default()
        }
    }

    fn discover_owned(&self) -> Result<Vec<GameEntry>> {
        let mut games = Vec::new();
        for root in heroic_config_roots() {
            let store_cache = root.join("store_cache");
            for (file, runner, key) in [
                ("legendary_library.json", "legendary", "library"),
                ("gog_library.json", "gog", "games"),
                ("nile_library.json", "nile", "library"),
            ] {
                if let Some(json) = read_json(&store_cache.join(file))? {
                    if let Some(items) = json.get(key).and_then(Value::as_array) {
                        for item in items {
                            if item.get("is_installed").and_then(Value::as_bool) == Some(true) {
                                continue;
                            }
                            let Some(app_name) = item
                                .get("app_name")
                                .or_else(|| item.get("id"))
                                .and_then(Value::as_str)
                            else {
                                continue;
                            };
                            let title = item
                                .get("title")
                                .and_then(Value::as_str)
                                .unwrap_or(app_name)
                                .to_string();
                            let external_id = format!("{runner}:{app_name}");
                            let provider_game_id =
                                ProviderGameId::new(ProviderId::Heroic, external_id);
                            games.push(GameEntry {
                                id: GameId::for_provider_game(&provider_game_id),
                                provider_game_id,
                                title,
                                platform: PlatformId::Heroic,
                                launcher: Some("heroic".into()),
                                launch_action: LaunchAction::Unsupported {
                                    reason: "Owned in Heroic but not installed".into(),
                                },
                                install_directory: None,
                                launch_arguments: vec![],
                                target: if cfg!(target_os = "windows") {
                                    ExecutionTarget::NativeWindows
                                } else {
                                    ExecutionTarget::NativeLinux
                                },
                                is_favorite: false,
                                is_installed: false,
                                legacy_ids: vec![],
                                metadata: store_metadata(item),
                            });
                        }
                    }
                }
            }
        }
        Ok(games)
    }

    fn discover_installed(&self) -> Result<Vec<GameEntry>> {
        let mut games = Vec::new();
        for root in heroic_config_roots() {
            let epic_library =
                read_json(&root.join("store_cache/legendary_library.json"))?.unwrap_or(Value::Null);
            if let Some(installed) =
                read_json(&root.join("legendaryConfig/legendary/installed.json"))?
            {
                if let Some(items) = installed.as_object() {
                    for (app, info) in items {
                        if info.get("is_dlc").and_then(Value::as_bool) == Some(true) {
                            continue;
                        }
                        if let Some(directory) = field(info, "install_path") {
                            if let Some(mut game) = heroic_entry(
                                ProviderId::Heroic,
                                format!("epic:{app}"),
                                app,
                                field(info, "title").unwrap_or(app),
                                directory,
                                "legendary",
                                PlatformId::Epic,
                            ) {
                                let cached = epic_library
                                    .get("library")
                                    .and_then(Value::as_array)
                                    .and_then(|items| {
                                        items
                                            .iter()
                                            .find(|item| field(item, "app_name") == Some(app))
                                    });
                                game.metadata = store_metadata(info);
                                if let Some(cached) = cached {
                                    let extra = store_metadata(cached);
                                    game.metadata.cover_art =
                                        game.metadata.cover_art.or(extra.cover_art);
                                    game.metadata.background_art =
                                        game.metadata.background_art.or(extra.background_art);
                                    game.metadata.icon_art =
                                        game.metadata.icon_art.or(extra.icon_art);
                                }
                                games.push(game);
                            }
                        }
                    }
                }
            }
            if let Some(installed) = read_json(&root.join("gog_store/installed.json"))? {
                let titles =
                    read_json(&root.join("store_cache/gog_library.json"))?.unwrap_or(Value::Null);
                if let Some(items) = installed.get("installed").and_then(Value::as_array) {
                    for info in items {
                        if info.get("is_dlc").and_then(Value::as_bool) == Some(true) {
                            continue;
                        }
                        let (Some(app), Some(directory)) =
                            (field(info, "appName"), field(info, "install_path"))
                        else {
                            continue;
                        };
                        let title = titles
                            .get("games")
                            .and_then(Value::as_array)
                            .and_then(|items| {
                                items
                                    .iter()
                                    .find(|item| field(item, "app_name") == Some(app))
                            })
                            .and_then(|item| field(item, "title"))
                            .or_else(|| field(info, "title"))
                            .unwrap_or(app);
                        if let Some(mut game) = heroic_entry(
                            ProviderId::Heroic,
                            format!("gog:{app}"),
                            app,
                            title,
                            directory,
                            "gog",
                            PlatformId::Gog,
                        ) {
                            game.metadata = store_metadata(info);
                            if let Some(cached) = titles
                                .get("games")
                                .and_then(Value::as_array)
                                .and_then(|items| {
                                    items
                                        .iter()
                                        .find(|item| field(item, "app_name") == Some(app))
                                })
                            {
                                let extra = store_metadata(cached);
                                game.metadata.cover_art =
                                    game.metadata.cover_art.or(extra.cover_art);
                                game.metadata.background_art =
                                    game.metadata.background_art.or(extra.background_art);
                                game.metadata.icon_art = game.metadata.icon_art.or(extra.icon_art);
                            }
                            games.push(game);
                        }
                    }
                }
            }
        }
        Ok(games)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn artwork_uses_https_provider_images_only() {
        assert_eq!(
            artwork(&json!({"art_cover": "https://images.example/game.jpg"})).as_deref(),
            Some("https://images.example/game.jpg")
        );
        assert!(artwork(&json!({"VaultThumbnailUrl": "file:///private/image.jpg"})).is_none());
        assert_eq!(artwork(&json!({"keyImages": [{"type": "DieselGameBoxWide", "url": "https://images.example/wide.jpg"}]})).as_deref(),
            Some("https://images.example/wide.jpg"));
    }

    #[test]
    fn heroic_artwork_distinguishes_cover_banner_and_logo() {
        let art = store_metadata(&json!({
            "art_square": "https://example.com/cover.jpg",
            "art_cover": "//images.gog-statics.com/banner.jpg",
            "art_logo": "https://example.com/logo.png"
        }));
        assert_eq!(
            art.cover_art.as_deref(),
            Some("https://example.com/cover.jpg")
        );
        assert_eq!(
            art.background_art.as_deref(),
            Some("https://images.gog-statics.com/banner.jpg")
        );
        assert_eq!(
            art.icon_art.as_deref(),
            Some("https://example.com/logo.png")
        );
    }

    #[test]
    fn store_cache_extracts_available_details() {
        let metadata = store_metadata(&json!({"description":"Example", "developer":"Studio",
            "publisher":"Publisher", "releaseDate":"2024", "genres":["Action", {"name":"Adventure"}]}));
        assert_eq!(metadata.description.as_deref(), Some("Example"));
        assert_eq!(metadata.developer.as_deref(), Some("Studio"));
        assert_eq!(metadata.genres, vec!["Action", "Adventure"]);
    }

    #[test]
    fn epic_skips_incomplete_and_missing_installations() {
        let directory = std::env::current_dir().unwrap();
        let manifest =
            json!({"AppName":"Example", "DisplayName":"Example Game", "InstallLocation":directory});
        let game = epic_manifest(&manifest).unwrap();
        assert_eq!(game.provider_game_id.external_id, "Example");
        let mut incomplete = manifest.clone();
        incomplete["bIsIncompleteInstall"] = json!(true);
        assert!(epic_manifest(&incomplete).is_none());
        assert!(
            epic_manifest(&json!({"AppName":"Example", "DisplayName":"Example Game"})).is_none()
        );
        let mut catalog = manifest;
        catalog["CatalogNamespace"] = json!("namespace");
        catalog["CatalogItemId"] = json!("catalog");
        assert!(matches!(epic_manifest(&catalog).unwrap().launch_action,
            LaunchAction::StoreUri { uri } if uri == "com.epicgames.launcher://apps/namespace%3Acatalog%3AExample?action=launch&silent=true"));
    }

    #[test]
    fn heroic_encodes_launch_identifier() {
        let directory = std::env::current_dir().unwrap();
        let game = heroic_entry(
            ProviderId::Heroic,
            "legendary:a b&c".into(),
            "a b&c",
            "Example",
            directory.to_str().unwrap(),
            "legendary",
            PlatformId::Epic,
        )
        .unwrap();
        assert!(matches!(game.launch_action,
            LaunchAction::StoreUri { uri } if uri == "heroic://launch?appName=a%20b%26c&runner=legendary"));
    }

    #[test]
    fn heroic_json_reader_distinguishes_missing_from_malformed_data() {
        let root =
            std::env::temp_dir().join(format!("gcc-heroic-fixture-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&root).unwrap();
        let missing = root.join("missing.json");
        assert!(read_json(&missing).unwrap().is_none());
        let malformed = root.join("installed.json");
        fs::write(&malformed, b"{not valid json").unwrap();
        assert!(read_json(&malformed).is_err());
        assert!(read_json(&root).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn heroic_ignores_entries_with_missing_install_directories() {
        assert!(heroic_entry(
            ProviderId::Heroic,
            "epic:missing".into(),
            "missing",
            "Missing Game",
            "path-that-does-not-exist",
            "legendary",
            PlatformId::Epic,
        )
        .is_none());
    }
}
