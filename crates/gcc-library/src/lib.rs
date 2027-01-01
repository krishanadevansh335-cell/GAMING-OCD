use gcc_core::{
    ExecutionTarget, GameEntry, GameId, GameMetadata, LaunchAction, LibraryScanResult, PlatformId,
    ProviderCapabilities, ProviderGameId, ProviderId, ProviderReport, ProviderScanError, Result,
};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

mod itch;
pub mod metadata;
pub use itch::ItchScanner;
mod stores;
mod windows_stores;
pub use stores::{EpicScanner, HeroicScanner};
pub use windows_stores::{
    AmazonScanner, BattleNetScanner, EaScanner, RiotScanner, UbisoftScanner, XboxScanner,
};

pub trait GameProvider: Send + Sync {
    fn id(&self) -> ProviderId;
    fn capabilities(&self) -> ProviderCapabilities;
    fn discover_installed(&self) -> Result<Vec<GameEntry>>;

    fn discover_owned(&self) -> Result<Vec<GameEntry>> {
        Ok(vec![])
    }

    fn validate_installation(&self, game: &GameEntry) -> Result<bool> {
        Ok(game
            .install_directory
            .as_deref()
            .is_some_and(|path| Path::new(path).is_dir()))
    }

    fn launch_action(&self, game: &GameEntry) -> Result<LaunchAction> {
        Ok(game.launch_action.clone())
    }
}

pub struct SteamScanner;

impl GameProvider for SteamScanner {
    fn id(&self) -> ProviderId {
        ProviderId::Steam
    }

    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            discover_installed: true,
            discover_owned: true,
            launch: true,
            ..ProviderCapabilities::default()
        }
    }

    fn discover_installed(&self) -> Result<Vec<GameEntry>> {
        let mut games = Vec::new();
        let mut seen_appids = HashSet::new();

        let library_roots = Self::discover_library_roots()?;
        for root in library_roots {
            let steamapps = root.join("steamapps");
            if !steamapps.is_dir() {
                continue;
            }

            let entries = fs::read_dir(&steamapps)?;

            for entry in entries {
                let path = entry?.path();
                let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };

                if !file_name.starts_with("appmanifest_") || !file_name.ends_with(".acf") {
                    continue;
                }

                if let Some(game) = Self::parse_appmanifest(&path, &steamapps)? {
                    if seen_appids.insert(game.provider_game_id.external_id.clone()) {
                        games.push(game);
                    }
                }
            }
        }

        games.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
        Ok(games)
    }

    fn discover_owned(&self) -> Result<Vec<GameEntry>> {
        let Some(steam_root) = Self::find_steam_root() else {
            return Ok(vec![]);
        };
        let userdata = steam_root.join("userdata");
        if !userdata.is_dir() {
            return Ok(vec![]);
        }

        let mut games = Vec::new();
        let mut seen = HashSet::new();
        if let Ok(users) = fs::read_dir(&userdata) {
            for user in users.flatten() {
                let localconfig = user.path().join("config").join("localconfig.vdf");
                if let Ok(content) = fs::read_to_string(&localconfig) {
                    for app_id in Self::parse_localconfig_apps(&content) {
                        if app_id != "228980" && seen.insert(app_id.clone()) {
                            let provider_game_id =
                                ProviderGameId::new(ProviderId::Steam, app_id.clone());
                            games.push(GameEntry {
                                id: GameId::for_provider_game(&provider_game_id),
                                provider_game_id,
                                title: format!("Steam App {}", app_id),
                                platform: PlatformId::Steam,
                                launcher: Some("steam".into()),
                                launch_action: LaunchAction::Unsupported {
                                    reason: "Owned in Steam but not installed".into(),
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
                                metadata: GameMetadata::default(),
                            });
                        }
                    }
                }
            }
        }
        Ok(games)
    }
}

impl SteamScanner {
    /// Finds the primary Steam installation folder and parses `libraryfolders.vdf`
    /// to collect all Steam library roots on the machine.
    pub fn discover_library_roots() -> Result<Vec<PathBuf>> {
        let mut roots = Vec::new();
        let mut seen = HashSet::new();

        if let Some(steam_root) = Self::find_steam_root() {
            let vdf_path = steam_root.join("steamapps").join("libraryfolders.vdf");
            if vdf_path.is_file() {
                let content = fs::read_to_string(&vdf_path)?;
                for lib_path in Self::parse_library_folders_vdf(&content) {
                    let normalized = lib_path.to_string_lossy().to_lowercase();
                    if lib_path.is_dir() && seen.insert(normalized) {
                        roots.push(lib_path);
                    }
                }
            }

            let root_key = steam_root.to_string_lossy().to_lowercase();
            if steam_root.is_dir() && seen.insert(root_key) {
                roots.push(steam_root);
            }
        }

        Ok(roots)
    }

    fn find_steam_root() -> Option<PathBuf> {
        #[cfg(target_os = "windows")]
        {
            // Query HKCU\Software\Valve\Steam\SteamPath via reg.exe
            if let Ok(output) = std::process::Command::new("reg")
                .args(["query", r"HKCU\Software\Valve\Steam", "/v", "SteamPath"])
                .output()
            {
                if output.status.success() {
                    let stdout = String::from_utf8_lossy(&output.stdout);
                    for line in stdout.lines() {
                        if line.contains("SteamPath") {
                            if let Some(idx) = line.find("REG_SZ") {
                                let raw_path = line[idx + "REG_SZ".len()..].trim();
                                let candidate = PathBuf::from(raw_path.replace('/', "\\"));
                                if candidate.is_dir() {
                                    return Some(candidate);
                                }
                            }
                        }
                    }
                }
            }

            // Common fallback locations on Windows
            for fallback in [
                r"C:\Program Files (x86)\Steam",
                r"C:\Program Files\Steam",
                r"C:\Steam",
            ] {
                let p = PathBuf::from(fallback);
                if p.is_dir() {
                    return Some(p);
                }
            }

            // Custom Steam installs are common. In sandboxed desktop environments the
            // registry lookup can be denied, so discover the launcher path from an
            // installed app manifest in a Steam library on the local drives.
            for drive in ['C', 'D', 'E', 'F'] {
                let drive_root = PathBuf::from(format!("{drive}:\\"));
                if drive_root.join("Steam.exe").is_file() {
                    return Some(drive_root);
                }
                let Ok(entries) = fs::read_dir(&drive_root) else {
                    continue;
                };
                for entry in entries.flatten() {
                    let candidate = entry.path();
                    if !candidate.is_dir() {
                        continue;
                    }
                    if candidate.join("Steam.exe").is_file() {
                        return Some(candidate);
                    }
                    if let Some(root) = Self::root_from_library_manifest(&candidate) {
                        return Some(root);
                    }
                }
            }
        }

        #[cfg(not(target_os = "windows"))]
        {
            if let Ok(home) = std::env::var("HOME") {
                for rel in [
                    ".local/share/Steam",
                    ".steam/steam",
                    ".var/app/com.valvesoftware.Steam/data/Steam",
                ] {
                    let p = PathBuf::from(&home).join(rel);
                    if p.is_dir() {
                        return Some(p);
                    }
                }
            }
        }

        None
    }

    #[cfg(target_os = "windows")]
    fn root_from_library_manifest(library_root: &Path) -> Option<PathBuf> {
        let steamapps = library_root.join("steamapps");
        let entries = fs::read_dir(steamapps).ok()?;
        for entry in entries.flatten() {
            let path = entry.path();
            let is_manifest = path
                .file_name()
                .and_then(|name| name.to_str())
                .is_some_and(|name| {
                    name.starts_with("appmanifest_")
                        && path
                            .extension()
                            .is_some_and(|ext| ext.eq_ignore_ascii_case("acf"))
                });
            if !is_manifest {
                continue;
            }
            let Ok(content) = fs::read_to_string(path) else {
                continue;
            };
            for line in content.lines() {
                if let Some((key, value)) = Self::parse_vdf_kv(line) {
                    if key.eq_ignore_ascii_case("LauncherPath") {
                        let launcher = PathBuf::from(value.replace("\\\\", "\\"));
                        if launcher.is_file() {
                            return launcher.parent().map(Path::to_path_buf);
                        }
                    }
                }
            }
        }
        None
    }

    fn parse_localconfig_apps(content: &str) -> Vec<String> {
        let mut app_ids = Vec::new();
        let mut in_apps = false;
        let mut depth: i32 = 0;

        for line in content.lines() {
            let trimmed = line.trim();
            if !in_apps {
                if trimmed.eq_ignore_ascii_case("\"apps\"") {
                    in_apps = true;
                    depth = 0;
                }
                continue;
            }
            if trimmed == "{" {
                depth += 1;
                continue;
            }
            if trimmed == "}" {
                depth -= 1;
                if depth <= 0 {
                    break;
                }
                continue;
            }
            if depth == 1 && trimmed.starts_with('"') && trimmed.ends_with('"') && trimmed.len() > 2
            {
                let key = &trimmed[1..trimmed.len() - 1];
                if key.chars().all(|c| c.is_ascii_digit()) {
                    app_ids.push(key.to_string());
                }
            }
        }
        app_ids
    }

    fn parse_library_folders_vdf(content: &str) -> Vec<PathBuf> {
        let mut paths = Vec::new();
        for line in content.lines() {
            if let Some((key, val)) = Self::parse_vdf_kv(line) {
                if key.eq_ignore_ascii_case("path") {
                    let unescaped = val.replace("\\\\", "\\");
                    paths.push(PathBuf::from(unescaped));
                }
            }
        }
        paths
    }

    fn parse_appmanifest(manifest_path: &Path, steamapps_dir: &Path) -> Result<Option<GameEntry>> {
        let content = match fs::read_to_string(manifest_path) {
            Ok(content) => content,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error.into()),
        };
        Ok(Self::parse_appmanifest_content(&content, steamapps_dir))
    }

    fn parse_appmanifest_content(content: &str, steamapps_dir: &Path) -> Option<GameEntry> {
        let mut appid = None;
        let mut name = None;
        let mut installdir = None;

        for line in content.lines() {
            if let Some((key, val)) = Self::parse_vdf_kv(line) {
                match key.to_ascii_lowercase().as_str() {
                    "appid" => appid = Some(val),
                    "name" => name = Some(val),
                    "installdir" => installdir = Some(val),
                    _ => {}
                }
            }
        }

        let appid = appid?;
        // Filter out Steamworks Common Redistributables (228980)
        if appid == "228980" {
            return None;
        }

        let title = name.unwrap_or_else(|| format!("Steam App {}", appid));
        let install_path = installdir.map(|d| steamapps_dir.join("common").join(d));

        // Only include titles whose install directory actually exists on disk
        let valid_install_dir = install_path.filter(|p| p.is_dir());
        valid_install_dir.as_ref()?;

        let target = if cfg!(target_os = "windows") {
            ExecutionTarget::NativeWindows
        } else {
            ExecutionTarget::NativeLinux
        };

        let provider_game_id = ProviderGameId::new(ProviderId::Steam, appid.clone());
        Some(GameEntry {
            id: GameId::for_provider_game(&provider_game_id),
            provider_game_id,
            title,
            platform: PlatformId::Steam,
            launcher: Some("Steam".into()),
            launch_action: LaunchAction::StoreUri {
                uri: format!("steam://rungameid/{appid}"),
            },
            install_directory: valid_install_dir.map(|p| p.to_string_lossy().into_owned()),
            launch_arguments: vec![],
            target,
            is_favorite: false,
            is_installed: true,
            legacy_ids: vec![format!("steam_{appid}")],
            metadata: GameMetadata::default(),
        })
    }

    fn parse_vdf_kv(line: &str) -> Option<(String, String)> {
        let mut parts = Vec::new();
        let mut in_quotes = false;
        let mut current = String::new();
        let mut chars = line.chars().peekable();

        while let Some(c) = chars.next() {
            match c {
                '"' => {
                    if in_quotes {
                        parts.push(std::mem::take(&mut current));
                        in_quotes = false;
                        if parts.len() == 2 {
                            break;
                        }
                    } else {
                        in_quotes = true;
                    }
                }
                '\\' if in_quotes => {
                    if let Some(next) = chars.next() {
                        current.push('\\');
                        current.push(next);
                    }
                }
                _ if in_quotes => current.push(c),
                _ => {}
            }
        }

        if parts.len() == 2 {
            Some((parts.remove(0), parts.remove(0)))
        } else {
            None
        }
    }
}

pub struct ManualProvider;

impl ManualProvider {
    pub fn import(&self, executable: &Path, title: Option<&str>) -> Result<GameEntry> {
        if !executable.is_file() {
            return Err(gcc_core::GccError::LibraryScan(format!(
                "Selected game executable does not exist: {}",
                executable.display()
            )));
        }
        #[cfg(target_os = "windows")]
        if !executable
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.eq_ignore_ascii_case("exe"))
        {
            return Err(gcc_core::GccError::LibraryScan(
                "Select a Windows game executable with the .exe extension.".into(),
            ));
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if executable.metadata()?.permissions().mode() & 0o111 == 0 {
                return Err(gcc_core::GccError::LibraryScan(
                    "Selected Linux game file is not executable.".into(),
                ));
            }
        }
        let name = title
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(ToOwned::to_owned)
            .or_else(|| {
                executable
                    .file_stem()
                    .and_then(|stem| stem.to_str())
                    .map(ToOwned::to_owned)
            })
            .ok_or_else(|| {
                gcc_core::GccError::LibraryScan(
                    "Could not determine a title for the selected executable.".into(),
                )
            })?;
        let identity_path = executable
            .canonicalize()
            .unwrap_or_else(|_| executable.to_path_buf())
            .to_string_lossy()
            .into_owned();
        #[cfg(target_os = "windows")]
        let external_id = identity_path.to_lowercase();
        #[cfg(not(target_os = "windows"))]
        let external_id = identity_path;
        let provider_game_id = ProviderGameId::new(ProviderId::Manual, external_id);
        Ok(GameEntry {
            id: GameId::for_provider_game(&provider_game_id),
            provider_game_id,
            title: name,
            platform: PlatformId::Manual,
            launcher: Some("GAMING-OCD".into()),
            launch_action: LaunchAction::Executable {
                path: executable.to_string_lossy().into_owned(),
            },
            install_directory: executable
                .parent()
                .map(|path| path.to_string_lossy().into_owned()),
            launch_arguments: vec![],
            target: if cfg!(target_os = "windows") {
                ExecutionTarget::NativeWindows
            } else {
                ExecutionTarget::NativeLinux
            },
            is_favorite: false,
            is_installed: true,
            legacy_ids: Vec::new(),
            metadata: GameMetadata::default(),
        })
    }
}

impl GameProvider for ManualProvider {
    fn id(&self) -> ProviderId {
        ProviderId::Manual
    }

    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            launch: true,
            import_manual_game: true,
            ..ProviderCapabilities::default()
        }
    }

    fn discover_installed(&self) -> Result<Vec<GameEntry>> {
        Ok(Vec::new())
    }

    fn validate_installation(&self, game: &GameEntry) -> Result<bool> {
        match &game.launch_action {
            LaunchAction::Executable { path } => Ok(Path::new(path).is_file()),
            _ => Ok(false),
        }
    }
}

pub fn scan_installed_games() -> LibraryScanResult {
    scan_installed_games_with_itch_roots(vec![])
}

pub fn scan_installed_games_with_itch_roots(roots: Vec<PathBuf>) -> LibraryScanResult {
    let mut providers = installed_providers();
    let itch = ItchScanner { roots };
    #[cfg(windows)]
    providers.push(&itch);
    #[cfg(not(windows))]
    let _ = &itch;
    scan_providers(&providers, false)
}

pub fn scan_all_games() -> LibraryScanResult {
    let mut providers = installed_providers();
    let itch = ItchScanner::default();
    #[cfg(windows)]
    providers.push(&itch);
    #[cfg(not(windows))]
    let _ = &itch;
    scan_providers(&providers, true)
}

pub fn provider_capabilities() -> Vec<ProviderReport> {
    let mut providers = installed_providers();
    let itch = ItchScanner::default();
    #[cfg(windows)]
    providers.push(&itch);
    #[cfg(not(windows))]
    let _ = &itch;
    providers
        .iter()
        .map(|provider| ProviderReport {
            provider: provider.id(),
            capabilities: provider.capabilities(),
        })
        .collect()
}

fn installed_providers() -> Vec<&'static dyn GameProvider> {
    let mut providers: Vec<&dyn GameProvider> =
        vec![&SteamScanner, &EpicScanner, &HeroicScanner, &ManualProvider];
    #[cfg(windows)]
    providers.extend([
        &UbisoftScanner as &dyn GameProvider,
        &BattleNetScanner,
        &EaScanner,
        &RiotScanner,
        &XboxScanner,
        &AmazonScanner,
    ]);
    providers
}

fn scan_providers(providers: &[&dyn GameProvider], include_owned: bool) -> LibraryScanResult {
    let mut games = Vec::new();
    let mut errors = Vec::new();
    let mut scanned_providers = Vec::new();
    let provider_capabilities = providers
        .iter()
        .map(|provider| ProviderReport {
            provider: provider.id(),
            capabilities: provider.capabilities(),
        })
        .collect();
    let mut identities = HashSet::new();
    for provider in providers {
        match provider.discover_installed() {
            Ok(discovered) => {
                scanned_providers.push(provider.id());
                for mut game in discovered {
                    if game.provider_game_id.provider != provider.id() {
                        errors.push(ProviderScanError {
                            provider: provider.id(),
                            message: format!(
                                "Provider returned an identity scoped to {}.",
                                game.provider_game_id.provider.as_str()
                            ),
                        });
                        continue;
                    }
                    if game.id != GameId::for_provider_game(&game.provider_game_id) {
                        errors.push(ProviderScanError {
                            provider: provider.id(),
                            message: format!(
                                "Provider returned an unstable GCC identity for {}.",
                                game.title
                            ),
                        });
                        continue;
                    }
                    let identity = (
                        game.provider_game_id.provider,
                        game.provider_game_id.external_id.clone(),
                    );
                    if identities.insert(identity) {
                        match provider.validate_installation(&game) {
                            Ok(is_installed) => game.is_installed = is_installed,
                            Err(error) => {
                                errors.push(ProviderScanError {
                                    provider: provider.id(),
                                    message: format!("Could not check installation state: {error}"),
                                });
                                game.is_installed = false;
                            }
                        }
                        match provider.launch_action(&game) {
                            Ok(action) => game.launch_action = action,
                            Err(error) => {
                                let reason = format!("Could not resolve launch action: {error}");
                                errors.push(ProviderScanError {
                                    provider: provider.id(),
                                    message: format!("{}: {reason}", game.title),
                                });
                                game.launch_action = LaunchAction::Unsupported { reason };
                            }
                        }
                        games.push(game);
                    }
                }
            }
            Err(error) => errors.push(ProviderScanError {
                provider: provider.id(),
                message: error.to_string(),
            }),
        }

        if include_owned {
            if let Ok(owned) = provider.discover_owned() {
                for mut game in owned {
                    let identity = (
                        game.provider_game_id.provider,
                        game.provider_game_id.external_id.clone(),
                    );
                    if identities.insert(identity) {
                        game.is_installed = false;
                        games.push(game);
                    }
                }
            }
        }
    }
    games.sort_by_cached_key(|game| game.title.to_lowercase());
    LibraryScanResult {
        games,
        provider_capabilities,
        scanned_providers,
        provider_errors: errors,
    }
}

/// Discovers candidate `.exe` filenames inside a game's installation directory
/// (depth up to 2 subdirectories), ignoring uninstallers and redistributables.
pub fn discover_game_executables(install_dir: &Path) -> Vec<String> {
    let mut exes = Vec::new();
    collect_exes(install_dir, 0, 2, &mut exes);
    exes
}

fn collect_exes(dir: &Path, depth: usize, max_depth: usize, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() && depth < max_depth {
            collect_exes(&path, depth + 1, max_depth, out);
        } else if path.is_file() {
            if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                if ext.eq_ignore_ascii_case("exe") {
                    if let Some(fname) = path.file_name().and_then(|n| n.to_str()) {
                        let lower = fname.to_lowercase();
                        let skip = lower.contains("unins")
                            || lower.contains("crash")
                            || lower.contains("redist")
                            || lower.contains("vcredist")
                            || lower.contains("dxsetup")
                            || lower.contains("dotnet")
                            || lower.contains("install")
                            || lower.contains("anticheat")
                            || lower.contains("anti_cheat")
                            || lower.contains("gameservicelauncher")
                            || lower.contains("battleye");
                        if !skip && !out.iter().any(|x| x.eq_ignore_ascii_case(fname)) {
                            out.push(fname.to_string());
                        }
                    }
                }
            }
        }
    }
}

#[cfg(test)]
mod provider_tests {
    use super::*;

    struct GoodProvider;
    impl GameProvider for GoodProvider {
        fn id(&self) -> ProviderId {
            ProviderId::Steam
        }
        fn capabilities(&self) -> ProviderCapabilities {
            ProviderCapabilities::default()
        }
        fn discover_installed(&self) -> Result<Vec<GameEntry>> {
            let provider_game_id = ProviderGameId::new(ProviderId::Steam, "1");
            Ok(vec![GameEntry {
                id: GameId::for_provider_game(&provider_game_id),
                provider_game_id,
                title: "Example".into(),
                platform: PlatformId::Steam,
                launcher: None,
                launch_action: LaunchAction::StoreUri {
                    uri: "steam://run/1".into(),
                },
                install_directory: None,
                launch_arguments: Vec::new(),
                target: ExecutionTarget::Unknown,
                is_favorite: false,
                is_installed: true,
                legacy_ids: Vec::new(),
                metadata: GameMetadata::default(),
            }])
        }
    }

    struct BrokenProvider;
    impl GameProvider for BrokenProvider {
        fn id(&self) -> ProviderId {
            ProviderId::Epic
        }
        fn capabilities(&self) -> ProviderCapabilities {
            ProviderCapabilities::default()
        }
        fn discover_installed(&self) -> Result<Vec<GameEntry>> {
            Err(gcc_core::GccError::LibraryScan("fixture failure".into()))
        }
    }

    struct DuplicateSteamProvider;
    impl GameProvider for DuplicateSteamProvider {
        fn id(&self) -> ProviderId {
            ProviderId::Steam
        }
        fn capabilities(&self) -> ProviderCapabilities {
            ProviderCapabilities::default()
        }
        fn discover_installed(&self) -> Result<Vec<GameEntry>> {
            let provider_game_id = ProviderGameId::new(ProviderId::Steam, "1");
            Ok(vec![GameEntry {
                id: GameId::for_provider_game(&provider_game_id),
                provider_game_id,
                title: "Duplicate title".into(),
                platform: PlatformId::Steam,
                launcher: None,
                launch_action: LaunchAction::StoreUri {
                    uri: "steam://run/1".into(),
                },
                install_directory: Some(std::env::current_dir().unwrap().to_string_lossy().into()),
                launch_arguments: Vec::new(),
                target: ExecutionTarget::Unknown,
                is_favorite: false,
                is_installed: true,
                legacy_ids: Vec::new(),
                metadata: GameMetadata::default(),
            }])
        }
    }

    #[test]
    fn one_provider_failure_keeps_other_games_and_reports_the_error() {
        let providers: [&dyn GameProvider; 2] = [&GoodProvider, &BrokenProvider];
        let result = scan_providers(&providers, false);
        assert_eq!(result.games.len(), 1);
        assert_eq!(result.provider_errors.len(), 1);
        assert_eq!(result.provider_errors[0].provider, ProviderId::Epic);
        assert_eq!(result.scanned_providers, vec![ProviderId::Steam]);
        assert_eq!(result.provider_capabilities.len(), 2);
    }

    #[test]
    fn duplicate_provider_identity_is_not_merged_by_title() {
        let providers: [&dyn GameProvider; 2] = [&GoodProvider, &DuplicateSteamProvider];
        let result = scan_providers(&providers, false);
        assert_eq!(result.games.len(), 1);
        assert_eq!(result.games[0].title, "Example");
    }

    #[test]
    fn steam_manifest_fixtures_accept_valid_and_skip_missing_or_malformed_installs() {
        let root = std::env::temp_dir().join(format!("gcc-steam-fixture-{}", uuid::Uuid::new_v4()));
        let steamapps = root.join("steamapps");
        let install = steamapps.join("common/Example Game");
        fs::create_dir_all(&install).unwrap();
        let manifest = "\"AppState\"\n{\n\"appid\" \"1172470\"\n\"name\" \"Example Game\"\n\"installdir\" \"Example Game\"\n}";
        let game = SteamScanner::parse_appmanifest_content(manifest, &steamapps).unwrap();
        assert_eq!(game.provider_game_id.external_id, "1172470");
        assert!(SteamScanner::parse_appmanifest_content("malformed", &steamapps).is_none());
        assert!(SteamScanner::parse_appmanifest_content(
            "\"appid\" \"2\"\n\"name\" \"Missing\"\n\"installdir\" \"No such folder\"",
            &steamapps,
        )
        .is_none());
        let unreadable_manifest = steamapps.join("unreadable.acf");
        fs::create_dir(&unreadable_manifest).unwrap();
        assert!(SteamScanner::parse_appmanifest(&unreadable_manifest, &steamapps).is_err());
        fs::remove_dir_all(root).unwrap();
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn steam_library_manifest_recovers_a_custom_launcher_path() {
        let fixture =
            std::env::temp_dir().join(format!("gcc-steam-root-fixture-{}", uuid::Uuid::new_v4()));
        let launcher_root = fixture.join("Custom Steam");
        let library_root = fixture.join("SteamLibrary");
        let steamapps = library_root.join("steamapps");
        fs::create_dir_all(&launcher_root).unwrap();
        fs::create_dir_all(&steamapps).unwrap();
        let launcher = launcher_root.join("Steam.exe");
        fs::write(&launcher, b"fixture").unwrap();
        let escaped_path = launcher.to_string_lossy().replace('\\', "\\\\");
        fs::write(
            steamapps.join("appmanifest_1172470.acf"),
            format!("\"LauncherPath\" \"{escaped_path}\""),
        )
        .unwrap();
        assert_eq!(
            SteamScanner::root_from_library_manifest(&library_root),
            Some(launcher_root)
        );
        fs::remove_dir_all(fixture).unwrap();
    }

    #[test]
    fn manual_import_rejects_missing_files_and_uses_the_file_name_as_title() {
        let provider = ManualProvider;
        let missing = std::env::temp_dir().join("gcc-manual-import-missing-game-file");
        assert!(provider.import(&missing, None).is_err());
        let path = std::env::current_exe().unwrap();
        let game = provider.import(&path, None).unwrap();
        assert_eq!(game.title, path.file_stem().unwrap().to_string_lossy());
        assert!(matches!(
            game.launch_action,
            LaunchAction::Executable { .. }
        ));
        assert_eq!(
            provider.import(&path, None).unwrap().provider_game_id,
            game.provider_game_id
        );
    }
}
