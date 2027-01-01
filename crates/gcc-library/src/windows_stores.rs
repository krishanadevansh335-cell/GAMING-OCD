use crate::GameProvider;
use gcc_core::{ProviderCapabilities, ProviderId, Result};

pub struct UbisoftScanner;
pub struct BattleNetScanner;
pub struct EaScanner;
pub struct RiotScanner;
pub struct XboxScanner;
pub struct AmazonScanner;

impl GameProvider for AmazonScanner {
    fn id(&self) -> ProviderId {
        ProviderId::Amazon
    }
    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            discover_installed: cfg!(windows),
            launch: cfg!(windows),
            ..Default::default()
        }
    }
    fn discover_installed(&self) -> Result<Vec<gcc_core::GameEntry>> {
        #[cfg(windows)]
        return windows::scan_amazon();
        #[cfg(not(windows))]
        Ok(vec![])
    }
}

fn amazon_product_id(uninstall: &str) -> Option<&str> {
    if !uninstall
        .to_ascii_lowercase()
        .contains("amazon game remover")
    {
        return None;
    }
    let mut tokens = uninstall.split_whitespace();
    while let Some(token) = tokens.next() {
        if token.eq_ignore_ascii_case("-p") {
            let id = tokens.next()?.trim_matches('"');
            return (!id.is_empty()
                && id.len() <= 128
                && !id.starts_with('.')
                && !id.contains("..")
                && id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b".-".contains(&b)))
            .then_some(id);
        }
    }
    None
}

fn amazon_entry(title: &str, directory: &str, uninstall: &str) -> Option<gcc_core::GameEntry> {
    use gcc_core::*;
    let id = amazon_product_id(uninstall)?;
    if title.trim().is_empty() || directory.is_empty() {
        return None;
    }
    let provider_game_id = ProviderGameId::new(ProviderId::Amazon, id);
    Some(GameEntry {
        id: GameId::for_provider_game(&provider_game_id),
        provider_game_id,
        title: title.trim().into(),
        platform: PlatformId::Amazon,
        launcher: Some("Amazon Games".into()),
        launch_action: LaunchAction::StoreUri {
            uri: format!("amazon-games://play/{id}"),
        },
        install_directory: Some(directory.into()),
        launch_arguments: vec![],
        target: ExecutionTarget::NativeWindows,
        is_favorite: false,
        is_installed: true,
        legacy_ids: vec![],
        metadata: GameMetadata::default(),
    })
}

impl GameProvider for XboxScanner {
    fn id(&self) -> ProviderId {
        ProviderId::Xbox
    }
    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            discover_installed: cfg!(windows),
            launch: cfg!(windows),
            ..Default::default()
        }
    }
    fn discover_installed(&self) -> Result<Vec<gcc_core::GameEntry>> {
        #[cfg(windows)]
        {
            use std::{os::windows::process::CommandExt, path::PathBuf, process::Command};
            let root = std::env::var_os("SystemRoot").ok_or_else(|| {
                gcc_core::GccError::LibraryScan("Windows system directory is unavailable.".into())
            })?;
            let shell = PathBuf::from(root).join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
            let output = Command::new(shell)
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    include_str!("xbox_discovery.ps1"),
                ])
                .creation_flags(0x08000000)
                .output()?;
            if !output.status.success() {
                let stderr = String::from_utf8_lossy(&output.stderr);
                let message = if stderr.contains("UnauthorizedAccessException")
                    || stderr.contains("Access is denied")
                {
                    "Windows denied access to registered Xbox packages. Run ONYX under the signed-in Windows account and retry the scan."
                } else {
                    "Windows could not enumerate registered Xbox games. Check the Windows AppX service and retry."
                };
                return Err(gcc_core::GccError::LibraryScan(message.into()));
            }
            let records: Vec<XboxRecord> = serde_json::from_slice(&output.stdout).map_err(|e| {
                gcc_core::GccError::LibraryScan(format!("Invalid Xbox game records: {e}"))
            })?;
            Ok(records.into_iter().filter_map(xbox_entry).collect())
        }
        #[cfg(not(windows))]
        Ok(vec![])
    }
    fn validate_installation(&self, game: &gcc_core::GameEntry) -> Result<bool> {
        // A registered package can be inaccessible to ordinary filesystem queries.
        Ok(matches!(
            game.launch_action,
            gcc_core::LaunchAction::XboxApp { .. }
        ))
    }
}

#[derive(serde::Deserialize)]
struct XboxRecord {
    title: String,
    aumid: String,
    directory: String,
}

fn xbox_entry(record: XboxRecord) -> Option<gcc_core::GameEntry> {
    use gcc_core::*;
    let (family, app) = record.aumid.split_once('!')?;
    if record.title.trim().is_empty()
        || record.directory.is_empty()
        || family.is_empty()
        || app.is_empty()
        || !family
            .bytes()
            .chain(app.bytes())
            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    {
        return None;
    }
    let provider_game_id = ProviderGameId::new(ProviderId::Xbox, &record.aumid);
    Some(GameEntry {
        id: GameId::for_provider_game(&provider_game_id),
        provider_game_id,
        title: record.title,
        platform: PlatformId::Xbox,
        launcher: Some("Xbox / PC Game Pass".into()),
        launch_action: LaunchAction::XboxApp {
            aumid: record.aumid,
        },
        install_directory: Some(record.directory),
        launch_arguments: vec![],
        target: ExecutionTarget::NativeWindows,
        is_favorite: false,
        is_installed: true,
        legacy_ids: vec![],
        metadata: GameMetadata::default(),
    })
}

impl GameProvider for RiotScanner {
    fn id(&self) -> ProviderId {
        ProviderId::Riot
    }
    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            discover_installed: cfg!(windows),
            launch: cfg!(windows),
            ..Default::default()
        }
    }
    fn discover_installed(&self) -> Result<Vec<gcc_core::GameEntry>> {
        #[cfg(windows)]
        {
            let Some(data) = std::env::var_os("ProgramData") else {
                return Ok(vec![]);
            };
            return riot_scan(&std::path::PathBuf::from(data).join("Riot Games"));
        }
        #[cfg(not(windows))]
        Ok(vec![])
    }
}

fn riot_title(product: &str) -> Option<&'static str> {
    match product {
        "valorant" => Some("VALORANT"),
        "league_of_legends" => Some("League of Legends"),
        "legends_of_runeterra" => Some("Legends of Runeterra"),
        _ => None,
    }
}

// Riot writes a plain or quoted scalar for this top-level setting.
fn riot_scalar<'a>(yaml: &'a str, key: &str) -> Option<String> {
    let value = yaml.lines().find_map(|line| {
        if line.starts_with(char::is_whitespace) {
            return None;
        }
        let (name, value) = line.split_once(':')?;
        (name == key).then_some(value.trim())
    })?;
    if value.starts_with('"') {
        serde_json::from_str(value).ok()
    } else if let Some(value) = value.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')) {
        Some(value.replace("''", "'"))
    } else if !value.is_empty() && !value.starts_with(['|', '>', '[', '{', '#']) {
        Some(value.to_owned())
    } else {
        None
    }
}

fn riot_entry(
    product: &str,
    patchline: &str,
    directory: &std::path::Path,
    client: &std::path::Path,
) -> Option<gcc_core::GameEntry> {
    use gcc_core::*;
    let title = riot_title(product)?;
    if patchline != "live"
        || !directory.is_absolute()
        || !directory.is_dir()
        || !client.is_absolute()
        || !client.is_file()
        || !client
            .file_name()?
            .eq_ignore_ascii_case("RiotClientServices.exe")
    {
        return None;
    }
    let provider_game_id = ProviderGameId::new(ProviderId::Riot, format!("{product}.{patchline}"));
    Some(GameEntry {
        id: GameId::for_provider_game(&provider_game_id),
        provider_game_id,
        title: title.into(),
        platform: PlatformId::Riot,
        launcher: Some("Riot Client".into()),
        launch_action: LaunchAction::RiotClient {
            path: client.to_str()?.into(),
            product: product.into(),
            patchline: patchline.into(),
        },
        install_directory: Some(directory.to_str()?.into()),
        launch_arguments: vec![],
        target: ExecutionTarget::NativeWindows,
        is_favorite: false,
        is_installed: true,
        legacy_ids: vec![],
        metadata: GameMetadata::default(),
    })
}

#[cfg(windows)]
fn riot_scan(root: &std::path::Path) -> Result<Vec<gcc_core::GameEntry>> {
    use gcc_core::GccError;
    use std::{fs, path::Path};
    let metadata = root.join("Metadata");
    let entries = match fs::read_dir(&metadata) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(e.into()),
    };
    let installs = fs::read(root.join("RiotClientInstalls.json"))?;
    let installs: serde_json::Value = serde_json::from_slice(&installs).map_err(|e| {
        GccError::LibraryScan(format!("Invalid Riot Client installation records: {e}"))
    })?;
    let client = ["rc_live", "rc_default"]
        .into_iter()
        .filter_map(|key| installs.get(key)?.as_str())
        .map(Path::new)
        .find(|path| {
            path.is_absolute()
                && path.is_file()
                && path
                    .file_name()
                    .is_some_and(|name| name.eq_ignore_ascii_case("RiotClientServices.exe"))
        })
        .ok_or_else(|| {
            GccError::LibraryScan(
                "Riot Client executable was not found in its installation records.".into(),
            )
        })?;
    let mut games = Vec::new();
    for entry in entries {
        let entry = entry?;
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        let Some((product, patchline)) = name.split_once('.') else {
            continue;
        };
        if riot_title(product).is_none() || patchline != "live" || !entry.path().is_dir() {
            continue;
        }
        let settings = [
            format!("{name}.product_settings.yaml"),
            format!("{name}_product_settings.yaml"),
        ]
        .into_iter()
        .map(|file| entry.path().join(file))
        .find(|path| path.is_file());
        let Some(settings) = settings else { continue };
        let yaml = match fs::read_to_string(&settings) {
            Ok(yaml) => yaml,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e.into()),
        };
        let Some(directory) = riot_scalar(&yaml, "product_install_full_path") else {
            return Err(GccError::LibraryScan(format!(
                "Missing installation path in {}.",
                settings.display()
            )));
        };
        if let Some(game) = riot_entry(product, patchline, Path::new(&directory), client) {
            games.push(game);
        }
    }
    games.sort_by(|a, b| a.title.cmp(&b.title));
    Ok(games)
}

impl GameProvider for EaScanner {
    fn id(&self) -> ProviderId {
        ProviderId::Ea
    }
    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            discover_installed: cfg!(windows),
            launch: cfg!(windows),
            ..Default::default()
        }
    }
    fn discover_installed(&self) -> Result<Vec<gcc_core::GameEntry>> {
        #[cfg(windows)]
        return windows::scan_ea();
        #[cfg(not(windows))]
        Ok(vec![])
    }
}

#[cfg(any(windows, test))]
fn ea_executable(directory: &std::path::Path, xml: &str) -> Option<std::path::PathBuf> {
    use quick_xml::{events::Event, Reader};
    let mut reader = Reader::from_str(xml);
    loop {
        match reader.read_event().ok()? {
            Event::Start(element) if element.name().as_ref() == "filePath" => {
                let raw = reader.read_text(element.name()).ok()?;
                let decoded = quick_xml::escape::unescape(raw.as_ref()).ok()?;
                let path = std::path::Path::new(decoded.trim());
                let candidate = if path.is_absolute() {
                    path.to_owned()
                } else {
                    directory.join(path)
                };
                let root = directory.canonicalize().ok()?;
                let candidate = candidate.canonicalize().ok()?;
                if candidate.starts_with(&root)
                    && candidate.is_file()
                    && candidate
                        .extension()
                        .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
                    && !candidate
                        .strip_prefix(&root)
                        .ok()?
                        .components()
                        .any(|part| part.as_os_str().eq_ignore_ascii_case("__Installer"))
                {
                    return Some(candidate);
                }
                return None;
            }
            Event::Eof => return None,
            _ => {}
        }
    }
}

#[cfg(any(windows, test))]
fn ea_entry(
    title: &str,
    directory: &std::path::Path,
    executable: &std::path::Path,
) -> Option<gcc_core::GameEntry> {
    use gcc_core::*;
    if title.trim().is_empty() {
        return None;
    }
    let provider_game_id = ProviderGameId::new(ProviderId::Ea, directory.to_str()?.to_lowercase());
    Some(GameEntry {
        id: GameId::for_provider_game(&provider_game_id),
        provider_game_id,
        title: title.trim().into(),
        platform: PlatformId::Ea,
        launcher: Some("EA App".into()),
        launch_action: LaunchAction::Executable {
            path: executable.to_str()?.into(),
        },
        install_directory: Some(directory.to_str()?.into()),
        launch_arguments: vec![],
        target: ExecutionTarget::NativeWindows,
        is_favorite: false,
        is_installed: true,
        legacy_ids: vec![],
        metadata: GameMetadata::default(),
    })
}

impl GameProvider for BattleNetScanner {
    fn id(&self) -> ProviderId {
        ProviderId::BattleNet
    }
    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            discover_installed: cfg!(windows),
            launch: cfg!(windows),
            ..Default::default()
        }
    }
    fn discover_installed(&self) -> Result<Vec<gcc_core::GameEntry>> {
        #[cfg(windows)]
        return windows::scan_battlenet();
        #[cfg(not(windows))]
        Ok(vec![])
    }
}

#[cfg(any(windows, test))]
fn battle_code(title: &str) -> Option<&'static str> {
    match title.trim().to_ascii_lowercase().as_str() {
        "overwatch" | "overwatch 2" => Some("Pro"),
        "diablo iv" | "diablo 4" => Some("Fen"),
        "world of warcraft" => Some("WoW"),
        "world of warcraft classic" => Some("WoWC"),
        "diablo iii" | "diablo 3" => Some("D3"),
        "hearthstone" => Some("WTCG"),
        "heroes of the storm" => Some("Hero"),
        "starcraft ii" | "starcraft 2" => Some("S2"),
        "starcraft: remastered" | "starcraft remastered" => Some("S1"),
        "warcraft iii" | "warcraft iii: reforged" => Some("W3"),
        "diablo ii: resurrected" => Some("OSI"),
        _ => None,
    }
}

#[cfg(any(windows, test))]
fn battle_entry(title: &str, directory: &str) -> Option<gcc_core::GameEntry> {
    use gcc_core::*;
    let code = battle_code(title)?;
    let provider_game_id = ProviderGameId::new(ProviderId::BattleNet, code);
    Some(GameEntry {
        id: GameId::for_provider_game(&provider_game_id),
        provider_game_id,
        title: title.trim().into(),
        platform: PlatformId::BattleNet,
        launcher: Some("Battle.net".into()),
        launch_action: LaunchAction::StoreUri {
            uri: format!("battlenet://{code}"),
        },
        install_directory: Some(directory.into()),
        launch_arguments: vec![],
        target: ExecutionTarget::NativeWindows,
        is_favorite: false,
        is_installed: true,
        legacy_ids: vec![],
        metadata: GameMetadata::default(),
    })
}

impl GameProvider for UbisoftScanner {
    fn id(&self) -> ProviderId {
        ProviderId::Ubisoft
    }

    fn capabilities(&self) -> ProviderCapabilities {
        ProviderCapabilities {
            discover_installed: cfg!(windows),
            launch: cfg!(windows),
            ..Default::default()
        }
    }

    fn discover_installed(&self) -> Result<Vec<gcc_core::GameEntry>> {
        #[cfg(windows)]
        return windows::scan();
        #[cfg(not(windows))]
        Ok(vec![])
    }
}

#[cfg(any(windows, test))]
fn entry(id: &str, title: &str, directory: &str) -> Option<gcc_core::GameEntry> {
    use gcc_core::*;
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) || title.trim().is_empty() {
        return None;
    }
    let provider_game_id = ProviderGameId::new(ProviderId::Ubisoft, id);
    Some(GameEntry {
        id: GameId::for_provider_game(&provider_game_id),
        provider_game_id,
        title: title.trim().to_owned(),
        platform: PlatformId::Ubisoft,
        launcher: Some("Ubisoft Connect".into()),
        launch_action: LaunchAction::StoreUri {
            uri: format!("uplay://launch/{id}/0"),
        },
        install_directory: Some(directory.to_owned()),
        launch_arguments: vec![],
        target: ExecutionTarget::NativeWindows,
        is_favorite: false,
        is_installed: true,
        legacy_ids: vec![],
        metadata: GameMetadata::default(),
    })
}

#[cfg(windows)]
mod windows {
    use gcc_core::{GameEntry, GccError, Result};
    use std::{
        path::Path,
        ptr::{null, null_mut},
    };
    use windows_sys::Win32::{
        Foundation::{
            ERROR_ACCESS_DENIED, ERROR_FILE_NOT_FOUND, ERROR_NO_MORE_ITEMS, ERROR_PATH_NOT_FOUND,
        },
        System::Registry::*,
    };

    struct Key(HKEY);
    impl Drop for Key {
        fn drop(&mut self) {
            unsafe {
                RegCloseKey(self.0);
            }
        }
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }
    fn error(code: u32) -> GccError {
        GccError::LibraryScan(format!(
            "Store registry access failed: {}",
            std::io::Error::from_raw_os_error(code as i32)
        ))
    }
    fn open(parent: HKEY, path: &str) -> Result<Option<Key>> {
        open_view(parent, path, KEY_WOW64_32KEY)
    }
    fn open_view(parent: HKEY, path: &str, view: u32) -> Result<Option<Key>> {
        let mut key = null_mut();
        let code =
            unsafe { RegOpenKeyExW(parent, wide(path).as_ptr(), 0, KEY_READ | view, &mut key) };
        match code {
            0 => Ok(Some(Key(key))),
            ERROR_FILE_NOT_FOUND | ERROR_PATH_NOT_FOUND => Ok(None),
            _ => Err(error(code)),
        }
    }
    fn uninstall_keys() -> Result<Vec<Key>> {
        let mut keys = Vec::new();
        for view in [KEY_WOW64_32KEY, KEY_WOW64_64KEY] {
            let Some(root) = open_view(
                HKEY_LOCAL_MACHINE,
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
                view,
            )?
            else {
                continue;
            };
            for index in 0.. {
                let mut buffer = [0u16; 256];
                let mut length = buffer.len() as u32;
                let code = unsafe {
                    RegEnumKeyExW(
                        root.0,
                        index,
                        buffer.as_mut_ptr(),
                        &mut length,
                        null(),
                        null_mut(),
                        null_mut(),
                        null_mut(),
                    )
                };
                if code == ERROR_NO_MORE_ITEMS {
                    break;
                }
                if code != 0 {
                    return Err(error(code));
                }
                let name = String::from_utf16_lossy(&buffer[..length as usize]);
                let mut key = null_mut();
                let code = unsafe {
                    RegOpenKeyExW(root.0, wide(&name).as_ptr(), 0, KEY_READ | view, &mut key)
                };
                match code {
                    0 => keys.push(Key(key)),
                    ERROR_ACCESS_DENIED | ERROR_FILE_NOT_FOUND | ERROR_PATH_NOT_FOUND => continue,
                    _ => return Err(error(code)),
                }
            }
        }
        Ok(keys)
    }
    fn value(key: &Key, name: &str) -> Result<Option<String>> {
        let mut data = vec![0u16; 32768];
        let mut bytes = (data.len() * 2) as u32;
        let code = unsafe {
            RegGetValueW(
                key.0,
                null(),
                wide(name).as_ptr(),
                RRF_RT_REG_SZ | RRF_RT_REG_EXPAND_SZ | RRF_NOEXPAND,
                null_mut(),
                data.as_mut_ptr().cast(),
                &mut bytes,
            )
        };
        match code {
            0 => Ok(Some(
                String::from_utf16_lossy(&data[..(bytes as usize / 2).min(data.len())])
                    .trim_end_matches('\0')
                    .to_owned(),
            )),
            ERROR_FILE_NOT_FOUND | windows_sys::Win32::Foundation::ERROR_UNSUPPORTED_TYPE => {
                Ok(None)
            }
            _ => Err(error(code)),
        }
    }

    pub fn scan_amazon() -> Result<Vec<GameEntry>> {
        let mut games = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for key in uninstall_keys()? {
            let Some(uninstall) = value(&key, "UninstallString")? else {
                continue;
            };
            if super::amazon_product_id(&uninstall).is_none() {
                continue;
            }
            let Some(title) = value(&key, "DisplayName")? else {
                continue;
            };
            let Some(directory) = value(&key, "InstallLocation")? else {
                continue;
            };
            let directory = directory.trim().trim_matches('"');
            if !Path::new(directory).is_dir() {
                continue;
            }
            if let Some(game) = super::amazon_entry(&title, directory, &uninstall) {
                if seen.insert(game.provider_game_id.external_id.clone()) {
                    games.push(game);
                }
            }
        }
        Ok(games)
    }

    pub fn scan_battlenet() -> Result<Vec<GameEntry>> {
        let mut games = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for key in uninstall_keys()? {
            let Some(publisher) = value(&key, "Publisher")? else {
                continue;
            };
            if !publisher.to_ascii_lowercase().contains("blizzard") {
                continue;
            }
            let Some(title) = value(&key, "DisplayName")? else {
                continue;
            };
            let Some(directory) = value(&key, "InstallLocation")? else {
                continue;
            };
            if !Path::new(&directory).is_dir() {
                continue;
            }
            if let Some(game) = super::battle_entry(&title, &directory) {
                if seen.insert(game.provider_game_id.external_id.clone()) {
                    games.push(game);
                }
            }
        }
        Ok(games)
    }

    pub fn scan_ea() -> Result<Vec<GameEntry>> {
        let mut games = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for key in uninstall_keys()? {
            let Some(publisher) = value(&key, "Publisher")? else {
                continue;
            };
            if !publisher.to_ascii_lowercase().contains("electronic arts") {
                continue;
            }
            let Some(title) = value(&key, "DisplayName")? else {
                continue;
            };
            let Some(directory) = value(&key, "InstallLocation")? else {
                continue;
            };
            let directory = Path::new(&directory);
            let manifest = directory.join("__Installer").join("installerdata.xml");
            let Ok(info) = std::fs::metadata(&manifest) else {
                continue;
            };
            if info.len() > 2 * 1024 * 1024 {
                continue;
            }
            let Ok(xml) = std::fs::read_to_string(manifest) else {
                continue;
            };
            let Some(executable) = super::ea_executable(directory, &xml) else {
                continue;
            };
            if let Some(game) = super::ea_entry(&title, directory, &executable) {
                if seen.insert(game.provider_game_id.external_id.clone()) {
                    games.push(game);
                }
            }
        }
        Ok(games)
    }

    pub fn scan() -> Result<Vec<GameEntry>> {
        let Some(root) = open(HKEY_LOCAL_MACHINE, r"SOFTWARE\Ubisoft\Launcher\Installs")? else {
            return Ok(vec![]);
        };
        let mut games = Vec::new();
        for index in 0.. {
            let mut buffer = [0u16; 256];
            let mut length = buffer.len() as u32;
            let code = unsafe {
                RegEnumKeyExW(
                    root.0,
                    index,
                    buffer.as_mut_ptr(),
                    &mut length,
                    null(),
                    null_mut(),
                    null_mut(),
                    null_mut(),
                )
            };
            if code == ERROR_NO_MORE_ITEMS {
                break;
            }
            if code != 0 {
                return Err(error(code));
            }
            let id = String::from_utf16_lossy(&buffer[..length as usize]);
            if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) {
                continue;
            }
            let Some(key) = open(root.0, &id)? else {
                continue;
            };
            let Some(directory) = value(&key, "InstallDir")? else {
                continue;
            };
            if !Path::new(&directory).is_dir() {
                continue;
            }
            let uninstall =
                format!(r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\UPlay Install {id}");
            let title = match open(HKEY_LOCAL_MACHINE, &uninstall)? {
                Some(key) => value(&key, "DisplayName")?,
                None => None,
            }
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| {
                Path::new(&directory)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or(&id)
                    .to_owned()
            });
            if let Some(game) = super::entry(&id, &title, &directory) {
                games.push(game);
            }
        }
        games.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
        Ok(games)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[cfg(windows)]
    #[test]
    #[ignore = "Reads the current Windows uninstall registry"]
    fn amazon_live_registry_scan() {
        let games = AmazonScanner.discover_installed().unwrap();
        assert!(games
            .iter()
            .all(|game| game.provider_game_id.provider == ProviderId::Amazon));
        eprintln!("Detected {} Amazon Games installations", games.len());
    }
    #[test]
    fn amazon_extracts_product_identity_without_executing_uninstall_command() {
        let command = r#""C:\Amazon Games\Amazon Game Remover.exe" -p "G1234-ABCD" -u user"#;
        let game = amazon_entry("Example", "C:/Games/Example", command).unwrap();
        assert_eq!(game.provider_game_id.external_id, "G1234-ABCD");
        assert_eq!(
            game.launch_action,
            gcc_core::LaunchAction::StoreUri {
                uri: "amazon-games://play/G1234-ABCD".into()
            }
        );
        assert!(amazon_product_id("other.exe -p G1234").is_none());
        assert!(amazon_product_id("Amazon Game Remover.exe -p bad&cmd").is_none());
        assert!(amazon_product_id("Amazon Game Remover.exe -p").is_none());
    }
    #[test]
    fn xbox_records_require_a_valid_registered_app_identity() {
        let record = |aumid: &str| XboxRecord {
            title: "Example Game".into(),
            aumid: aumid.into(),
            directory: "C:/XboxGames/Example".into(),
        };
        let game = xbox_entry(record("Publisher.Game_abc123!Game")).unwrap();
        assert_eq!(game.provider_game_id.provider, ProviderId::Xbox);
        assert!(matches!(
            game.launch_action,
            gcc_core::LaunchAction::XboxApp { .. }
        ));
        assert!(xbox_entry(record("Publisher.Game!Game & calc")).is_none());
        assert!(xbox_entry(record("Publisher.Game")).is_none());
        assert!(xbox_entry(record("Publisher.Game!Game!Other")).is_none());
    }
    #[test]
    fn riot_settings_and_client_handoff_are_validated() {
        assert_eq!(
            riot_scalar(
                "product_install_full_path: 'C:/Games/VALORANT'\nother: 1",
                "product_install_full_path"
            )
            .as_deref(),
            Some("C:/Games/VALORANT")
        );
        assert_eq!(
            riot_scalar(
                r#"product_install_full_path: "C:/Games/VALORANT""#,
                "product_install_full_path"
            )
            .as_deref(),
            Some("C:/Games/VALORANT")
        );
        assert!(riot_scalar(
            "  product_install_full_path: ignored",
            "product_install_full_path"
        )
        .is_none());
        let root = std::env::temp_dir().join(format!("onyx-riot-test-{}", gcc_core::GameId::new()));
        std::fs::create_dir_all(&root).unwrap();
        let client = root.join("RiotClientServices.exe");
        std::fs::write(&client, b"fixture").unwrap();
        let game = riot_entry("valorant", "live", &root, &client).unwrap();
        assert_eq!(game.provider_game_id.external_id, "valorant.live");
        assert!(matches!(
            game.launch_action,
            gcc_core::LaunchAction::RiotClient { .. }
        ));
        assert!(riot_entry("unknown", "live", &root, &client).is_none());
        assert!(riot_entry("valorant", "pbe", &root, &client).is_none());
        assert!(riot_entry("valorant", "live", &root, &root.join("other.exe")).is_none());
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn creates_stable_ubisoft_launch_and_rejects_invalid_ids() {
        let game = entry("123", " Example ", r"C:\Games\Example").unwrap();
        assert_eq!(game.title, "Example");
        assert_eq!(game.provider_game_id.provider, ProviderId::Ubisoft);
        assert_eq!(game.id, entry("123", "Renamed", "other").unwrap().id);
        assert!(entry("123?bad", "Example", "path").is_none());
        assert!(entry("", "Example", "path").is_none());
    }
    #[test]
    fn battle_net_only_launches_recognized_games() {
        let game = battle_entry("Overwatch 2", "C:/Games/Overwatch").unwrap();
        assert_eq!(
            game.launch_action,
            gcc_core::LaunchAction::StoreUri {
                uri: "battlenet://Pro".into()
            }
        );
        assert!(battle_entry("Battle.net", "C:/Games").is_none());
        assert!(battle_entry("Unknown Blizzard Tool", "C:/Games").is_none());
    }
    #[test]
    fn ea_manifest_only_accepts_existing_executables_inside_installation() {
        let root = std::env::temp_dir().join(format!("onyx-ea-test-{}", gcc_core::GameId::new()));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("game.exe"), b"fixture").unwrap();
        let xml = "<game><filePath>game.exe</filePath></game>";
        let exe = ea_executable(&root, xml).unwrap();
        assert!(ea_entry("Example", &root, &exe).is_some());
        assert!(ea_executable(&root, "<filePath>../outside.exe</filePath>").is_none());
        assert!(ea_executable(&root, "<filePath>missing.exe</filePath>").is_none());
        std::fs::remove_dir_all(root).unwrap();
    }
}
