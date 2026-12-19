use crate::{GameScanner, SteamScanner};
use gcc_core::{ExecutionTarget, GameEntry, PlatformId, Result};
use serde_json::Value;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

pub struct EpicScanner;
pub struct HeroicScanner;

fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_slice(&fs::read(path).ok()?).ok()
}

fn field<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key)?.as_str().filter(|s| !s.is_empty())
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
    id: String,
    title: String,
    platform: PlatformId,
    directory: &str,
    uri: String,
) -> GameEntry {
    GameEntry {
        id,
        title,
        platform,
        executable_path: Some(uri),
        install_directory: Some(directory.to_owned()),
        launch_arguments: vec![],
        target: if cfg!(target_os = "windows") {
            ExecutionTarget::NativeWindows
        } else {
            ExecutionTarget::Wine("Heroic".into())
        },
        is_favorite: false,
        banner_image: None,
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
    Some(entry(
        format!("epic_{}", uri_component(app)),
        title.to_owned(),
        PlatformId::Epic,
        directory,
        format!(
            "com.epicgames.launcher://apps/{}?action=launch&silent=true",
            uri_component(&launch_id)
        ),
    ))
}

impl GameScanner for EpicScanner {
    fn platform(&self) -> PlatformId {
        PlatformId::Epic
    }

    fn scan(&self) -> Result<Vec<GameEntry>> {
        #[cfg(target_os = "windows")]
        {
            let Some(program_data) = std::env::var_os("ProgramData") else {
                return Ok(vec![]);
            };
            let manifests =
                PathBuf::from(program_data).join("Epic/EpicGamesLauncher/Data/Manifests");
            let mut games = Vec::new();
            if let Ok(files) = fs::read_dir(manifests) {
                for file in files.flatten() {
                    let path = file.path();
                    if path
                        .extension()
                        .and_then(|s| s.to_str())
                        .is_some_and(|s| s.eq_ignore_ascii_case("item"))
                    {
                        if let Some(game) = read_json(&path).as_ref().and_then(epic_manifest) {
                            games.push(game);
                        }
                    }
                }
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
        format!("heroic_{runner}_{}", uri_component(app)),
        title.to_owned(),
        platform,
        directory,
        format!(
            "heroic://launch?appName={}&runner={runner}",
            uri_component(app)
        ),
    ))
}

impl GameScanner for HeroicScanner {
    fn platform(&self) -> PlatformId {
        PlatformId::Heroic
    }

    fn scan(&self) -> Result<Vec<GameEntry>> {
        let mut games = Vec::new();
        for root in heroic_config_roots() {
            if let Some(installed) =
                read_json(&root.join("legendaryConfig/legendary/installed.json"))
            {
                if let Some(items) = installed.as_object() {
                    for (app, info) in items {
                        if info.get("is_dlc").and_then(Value::as_bool) == Some(true) {
                            continue;
                        }
                        if let Some(directory) = field(info, "install_path") {
                            if let Some(game) = heroic_entry(
                                app,
                                field(info, "title").unwrap_or(app),
                                directory,
                                "legendary",
                                PlatformId::Epic,
                            ) {
                                games.push(game);
                            }
                        }
                    }
                }
            }
            if let Some(installed) = read_json(&root.join("gog_store/installed.json")) {
                let titles =
                    read_json(&root.join("store_cache/gog_library.json")).unwrap_or(Value::Null);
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
                        if let Some(game) =
                            heroic_entry(app, title, directory, "gog", PlatformId::Gog)
                        {
                            games.push(game);
                        }
                    }
                }
            }
        }
        Ok(games)
    }
}

/// Combine installed libraries, preferring the native Epic entry for the same installation.
pub fn scan_installed_games() -> Result<Vec<GameEntry>> {
    let mut games = Vec::new();
    let mut ids = HashSet::new();
    let mut installations = HashSet::new();
    for scanner in [
        &SteamScanner as &dyn GameScanner,
        &EpicScanner,
        &HeroicScanner,
    ] {
        for game in scanner.scan()? {
            let directory = game.install_directory.as_ref().map(|p| {
                if cfg!(target_os = "windows") {
                    p.to_lowercase()
                } else {
                    p.clone()
                }
            });
            if ids.contains(&game.id)
                || directory
                    .as_ref()
                    .is_some_and(|p| installations.contains(p))
            {
                continue;
            }
            ids.insert(game.id.clone());
            if let Some(directory) = directory {
                installations.insert(directory);
            }
            games.push(game);
        }
    }
    games.sort_by_cached_key(|game| game.title.to_lowercase());
    Ok(games)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn epic_skips_incomplete_and_missing_installations() {
        let directory = std::env::current_dir().unwrap();
        let manifest =
            json!({"AppName":"Example", "DisplayName":"Example Game", "InstallLocation":directory});
        let game = epic_manifest(&manifest).unwrap();
        assert_eq!(game.id, "epic_Example");
        let mut incomplete = manifest.clone();
        incomplete["bIsIncompleteInstall"] = json!(true);
        assert!(epic_manifest(&incomplete).is_none());
        assert!(
            epic_manifest(&json!({"AppName":"Example", "DisplayName":"Example Game"})).is_none()
        );
        let mut catalog = manifest;
        catalog["CatalogNamespace"] = json!("namespace");
        catalog["CatalogItemId"] = json!("catalog");
        assert_eq!(epic_manifest(&catalog).unwrap().executable_path.as_deref(),
            Some("com.epicgames.launcher://apps/namespace%3Acatalog%3AExample?action=launch&silent=true"));
    }

    #[test]
    fn heroic_encodes_launch_identifier() {
        let directory = std::env::current_dir().unwrap();
        let game = heroic_entry(
            "a b&c",
            "Example",
            directory.to_str().unwrap(),
            "legendary",
            PlatformId::Epic,
        )
        .unwrap();
        assert_eq!(
            game.executable_path.as_deref(),
            Some("heroic://launch?appName=a%20b%26c&runner=legendary")
        );
    }
}
