use base64::{engine::general_purpose::STANDARD, Engine};
use flate2::{read::GzDecoder, write::GzEncoder, Compression};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

// Automatic backups can run alongside UI commands. Serialize mutations so
// their read-modify-write operations cannot overwrite each other.
static SAVE_OPERATIONS: Mutex<()> = Mutex::new(());
fn lock_save_operations() -> Result<MutexGuard<'static, ()>, String> {
    SAVE_OPERATIONS
        .lock()
        .map_err(|_| "Save Manager is unavailable after a failed operation.".into())
}

async fn run_save_task<T: Send + 'static>(
    task: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|e| format!("Save Manager worker failed: {e}"))?
}

const ARCHIVE_VERSION: u32 = 1;
const MAX_FILE_BYTES: u64 = 128 * 1024 * 1024;
const MAX_TOTAL_BYTES: u64 = 512 * 1024 * 1024;
// Base64 expands save data by roughly one third. Leave room for the manifest.
const MAX_ARCHIVE_BYTES: u64 = 768 * 1024 * 1024;

fn read_bounded(reader: impl Read, limit: u64) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    reader
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Could not read backup archive: {e}"))?;
    if bytes.len() as u64 > limit {
        return Err("Backup archive exceeds the safety size limit.".into());
    }
    Ok(bytes)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveFolderConfig {
    pub game_id: String,
    pub game_title: String,
    pub folder_path: String,
    pub source: String, // "detected" | "manual"
    pub auto_backup_on_exit: bool,
    #[serde(default)]
    pub auto_backup_before_launch: bool,
    pub retention_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SaveBackupRecord {
    pub id: String,
    pub game_id: String,
    pub game_title: String,
    pub archive_path: String,
    pub archive_size_bytes: u64,
    pub file_count: usize,
    pub created_at_epoch_secs: u64,
    pub reason: String, // "manual" | "auto-launch" | "auto-exit" | "safety-pre-restore"
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct SaveManagerStore {
    configs: Vec<SaveFolderConfig>,
    backups: Vec<SaveBackupRecord>,
    #[serde(default)]
    ignored_detected: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SaveManagerState {
    pub backup_root: String,
    pub configs: Vec<SaveFolderConfig>,
    pub backups: Vec<SaveBackupRecord>,
    pub unsupported_note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ArchivedFile {
    relative_path: String,
    sha256: String,
    size_bytes: u64,
    content_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SaveArchive {
    version: u32,
    game_id: String,
    game_title: String,
    created_at_epoch_secs: u64,
    files: Vec<ArchivedFile>,
    payload_sha256: String,
}

fn data_root() -> PathBuf {
    #[cfg(target_os = "windows")]
    if let Some(base) = std::env::var_os("LOCALAPPDATA") {
        return PathBuf::from(base).join("gaming-ocd");
    }
    #[cfg(not(target_os = "windows"))]
    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home).join(".config").join("gaming-ocd");
    }
    std::env::temp_dir().join("gaming-ocd")
}

fn store_path() -> PathBuf {
    data_root().join("save_manager.json")
}

fn backup_root() -> PathBuf {
    data_root().join("save_backups")
}

fn now_epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

fn load_store_at(path: &Path) -> Result<SaveManagerStore, String> {
    match fs::read_to_string(path) {
        Ok(contents) => serde_json::from_str(&contents).map_err(|error| {
            format!(
                "Save Manager index '{}' is invalid. It was left unchanged: {error}",
                path.display()
            )
        }),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            Ok(SaveManagerStore::default())
        }
        Err(error) => Err(map_io_error("Could not read Save Manager index", error)),
    }
}

fn load_store() -> Result<SaveManagerStore, String> {
    load_store_at(&store_path())
}

fn save_store(store: &SaveManagerStore) -> Result<(), String> {
    let path = store_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Could not create store dir: {e}"))?;
    }
    let tmp = path.with_extension("json.tmp");
    let data = serde_json::to_vec_pretty(store).map_err(|e| e.to_string())?;
    let mut f = File::create(&tmp).map_err(|e| e.to_string())?;
    f.write_all(&data).map_err(|e| e.to_string())?;
    f.sync_all().map_err(|e| e.to_string())?;
    drop(f);
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

fn map_io_error(context: &str, err: std::io::Error) -> String {
    match err.raw_os_error() {
        Some(112) | Some(28) => format!("{context}: insufficient disk space ({err})."),
        Some(32) | Some(33) => {
            format!("{context}: file is locked by another process (close the game and retry).")
        }
        Some(5) | Some(13) => format!("{context}: permission denied ({err})."),
        _ => format!("{context}: {err}"),
    }
}

/// Validates a relative path from an archive to prevent path traversal or absolute writes.
pub fn validate_relative_path(raw: &str) -> Result<PathBuf, String> {
    if raw.is_empty() || raw.contains('\0') || raw.contains(':') {
        return Err("Archive contains an empty path or a forbidden character.".into());
    }
    if raw.starts_with('/') || raw.starts_with('\\') {
        return Err(format!("Archive path must be relative: '{raw}'."));
    }
    // Reject Windows drive prefixes like `C:...` on all platforms.
    let bytes = raw.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return Err(format!(
            "Archive path must not include a drive letter: '{raw}'."
        ));
    }
    let normalized = raw.replace('\\', "/");
    let path = Path::new(&normalized);
    let mut clean = PathBuf::new();
    for component in path.components() {
        match component {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("Archive path traversal blocked: '{raw}'."));
            }
        }
    }
    if clean.as_os_str().is_empty() {
        return Err(format!("Invalid archive path: '{raw}'."));
    }
    Ok(clean)
}

fn is_link_or_reparse(metadata: &fs::Metadata) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if metadata.file_attributes() & 0x400 != 0 {
            return true;
        }
    }
    metadata.file_type().is_symlink()
}

// Check each existing component before writing, including Windows junctions.
fn prepare_restore_destination(root: &Path, relative: &Path) -> Result<PathBuf, String> {
    let mut current = root.to_path_buf();
    let mut paths = vec![current.clone()];
    for component in relative.components() {
        current.push(component.as_os_str());
        paths.push(current.clone());
    }
    for path in paths {
        match fs::symlink_metadata(&path) {
            Ok(meta) if is_link_or_reparse(&meta) => {
                return Err(format!(
                    "Restore through a link or junction is blocked: '{}'",
                    path.display()
                ));
            }
            Ok(_) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(map_io_error("Could not inspect restore destination", error)),
        }
    }
    Ok(current)
}

fn collect_files(
    root: &Path,
    dir: &Path,
    total: &mut u64,
    out: &mut Vec<ArchivedFile>,
) -> Result<(), String> {
    let entries = fs::read_dir(dir)
        .map_err(|e| map_io_error(&format!("Could not read '{}'", dir.display()), e))?;
    for entry in entries {
        let entry = entry.map_err(|e| map_io_error("Directory read error", e))?;
        let path = entry.path();
        let meta = fs::symlink_metadata(&path)
            .map_err(|e| map_io_error(&format!("Could not inspect '{}'", path.display()), e))?;
        // Skip symlinks for safety so backups never follow links outside the save folder.
        if is_link_or_reparse(&meta) {
            continue;
        }
        if meta.is_dir() {
            collect_files(root, &path, total, out)?;
        } else if meta.is_file() {
            let size = meta.len();
            if size > MAX_FILE_BYTES {
                return Err(format!(
                    "Save file '{}' exceeds the 128 MiB per-file safety limit.",
                    path.display()
                ));
            }
            *total = total.saturating_add(size);
            if *total > MAX_TOTAL_BYTES {
                return Err("Save folder exceeds the 512 MiB backup safety limit.".into());
            }
            let rel = path
                .strip_prefix(root)
                .map_err(|_| "Internal relative path error.".to_owned())?
                .to_string_lossy()
                .replace('\\', "/");
            validate_relative_path(&rel)?;
            let file = File::open(&path)
                .map_err(|e| map_io_error(&format!("Could not read '{}'", path.display()), e))?;
            let mut bytes = Vec::new();
            file.take(MAX_FILE_BYTES + 1)
                .read_to_end(&mut bytes)
                .map_err(|e| map_io_error(&format!("Could not read '{}'", path.display()), e))?;
            if bytes.len() as u64 != size || bytes.len() as u64 > MAX_FILE_BYTES {
                return Err(format!(
                    "Save file '{}' changed during backup. Close the game and retry.",
                    path.display()
                ));
            }
            out.push(ArchivedFile {
                relative_path: rel,
                sha256: sha256_hex(&bytes),
                size_bytes: bytes.len() as u64,
                content_base64: STANDARD.encode(&bytes),
            });
        }
    }
    Ok(())
}

fn compute_payload_hash(files: &[ArchivedFile]) -> String {
    let mut hasher = Sha256::new();
    for f in files {
        hasher.update(f.relative_path.as_bytes());
        hasher.update(b"\0");
        hasher.update(f.sha256.as_bytes());
        hasher.update(b"\n");
    }
    hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

pub fn create_archive_from_folder(
    folder: &Path,
    dest_file: &Path,
    game_id: &str,
    game_title: &str,
) -> Result<(u64, usize, String), String> {
    if !folder.exists() {
        return Err(format!(
            "Save folder does not exist: '{}'.",
            folder.display()
        ));
    }
    if !folder.is_dir() {
        return Err(format!(
            "Save path is not a folder: '{}'.",
            folder.display()
        ));
    }
    let mut files = Vec::new();
    let mut total = 0u64;
    collect_files(folder, folder, &mut total, &mut files)?;
    files.sort_by(|a, b| a.relative_path.cmp(&b.relative_path));
    let payload_sha256 = compute_payload_hash(&files);
    let file_count = files.len();

    let archive = SaveArchive {
        version: ARCHIVE_VERSION,
        game_id: game_id.to_owned(),
        game_title: game_title.to_owned(),
        created_at_epoch_secs: now_epoch_secs(),
        files,
        payload_sha256,
    };

    if let Some(parent) = dest_file.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| map_io_error("Could not create backup directory", e))?;
    }
    let json = serde_json::to_vec(&archive).map_err(|e| e.to_string())?;
    let tmp = dest_file.with_extension("gz.tmp");
    let out = File::create(&tmp)
        .map_err(|e| map_io_error(&format!("Could not create backup '{}'", tmp.display()), e))?;
    let mut encoder = GzEncoder::new(out, Compression::default());
    encoder
        .write_all(&json)
        .map_err(|e| map_io_error("Could not compress backup", e))?;
    let file = encoder
        .finish()
        .map_err(|e| map_io_error("Could not finalize compressed backup", e))?;
    file.sync_all()
        .map_err(|e| map_io_error("Could not flush backup to disk", e))?;
    drop(file);
    fs::rename(&tmp, dest_file).map_err(|e| map_io_error("Could not save backup archive", e))?;

    let archive_bytes =
        fs::read(dest_file).map_err(|e| map_io_error("Could not verify written backup", e))?;
    Ok((
        archive_bytes.len() as u64,
        file_count,
        sha256_hex(&archive_bytes),
    ))
}

fn read_and_validate_archive(
    archive_path: &Path,
    expected_sha256: Option<&str>,
) -> Result<SaveArchive, String> {
    if !archive_path.is_file() {
        return Err(format!(
            "Backup archive is missing: '{}'.",
            archive_path.display()
        ));
    }
    let file = File::open(archive_path).map_err(|e| {
        map_io_error(
            &format!("Could not read archive '{}'", archive_path.display()),
            e,
        )
    })?;
    let raw = read_bounded(file, MAX_ARCHIVE_BYTES)?;
    if let Some(expected) = expected_sha256 {
        let actual = sha256_hex(&raw);
        if !actual.eq_ignore_ascii_case(expected) {
            return Err(
                "Backup archive integrity check failed (SHA-256 mismatch). Restore aborted.".into(),
            );
        }
    }
    let decoder = GzDecoder::new(raw.as_slice());
    let json = read_bounded(decoder, MAX_ARCHIVE_BYTES)?;
    let archive: SaveArchive = serde_json::from_slice(&json)
        .map_err(|e| format!("Backup archive manifest is invalid: {e}"))?;
    if archive.version != ARCHIVE_VERSION {
        return Err(format!(
            "Unsupported backup archive version {}.",
            archive.version
        ));
    }
    if compute_payload_hash(&archive.files) != archive.payload_sha256 {
        return Err("Backup archive payload checksum failed. Restore aborted.".into());
    }
    let mut total = 0u64;
    let mut paths = std::collections::HashSet::new();
    for f in &archive.files {
        let relative = validate_relative_path(&f.relative_path)?;
        #[cfg(windows)]
        let relative = relative.to_string_lossy().to_lowercase();
        if !paths.insert(relative) {
            return Err("Backup contains duplicate file paths.".into());
        }
        let decoded = STANDARD
            .decode(&f.content_base64)
            .map_err(|e| format!("Corrupt file data for '{}': {e}", f.relative_path))?;
        if decoded.len() as u64 > MAX_FILE_BYTES {
            return Err("Backup file exceeds the 128 MiB extraction safety limit.".into());
        }
        if decoded.len() as u64 != f.size_bytes {
            return Err("Backup file size does not match its manifest.".into());
        }
        if sha256_hex(&decoded) != f.sha256 {
            return Err(format!(
                "File checksum mismatch for '{}' inside backup. Restore aborted.",
                f.relative_path
            ));
        }
        total = total.saturating_add(decoded.len() as u64);
        if total > MAX_TOTAL_BYTES {
            return Err("Backup archive exceeds the 512 MiB extraction safety limit.".into());
        }
    }
    Ok(archive)
}

pub fn restore_archive_to_folder(
    archive_path: &Path,
    expected_sha256: Option<&str>,
    target_folder: &Path,
) -> Result<usize, String> {
    let archive = read_and_validate_archive(archive_path, expected_sha256)?;
    fs::create_dir_all(target_folder).map_err(|e| {
        map_io_error(
            &format!(
                "Could not prepare target folder '{}'",
                target_folder.display()
            ),
            e,
        )
    })?;
    let count = archive.files.len();
    for f in archive.files {
        let rel = validate_relative_path(&f.relative_path)?;
        let dest = prepare_restore_destination(target_folder, &rel)?;
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| map_io_error("Could not create subdirectory", e))?;
        }
        let decoded = STANDARD
            .decode(&f.content_base64)
            .map_err(|e| format!("Decode failed for '{}': {e}", f.relative_path))?;
        let tmp = dest.with_file_name(format!(".gccrestore-{}.tmp", uuid::Uuid::new_v4()));
        let mut out = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
            .map_err(|e| map_io_error(&format!("Could not write '{}'", dest.display()), e))?;
        out.write_all(&decoded)
            .map_err(|e| map_io_error(&format!("Could not write '{}'", dest.display()), e))?;
        out.sync_all()
            .map_err(|e| map_io_error(&format!("Could not flush '{}'", dest.display()), e))?;
        drop(out);
        fs::rename(&tmp, &dest)
            .map_err(|e| map_io_error(&format!("Could not replace '{}'", dest.display()), e))?;
    }
    Ok(count)
}

fn apply_retention(store: &mut SaveManagerStore, game_id: &str, max_keep: usize) -> Vec<PathBuf> {
    if max_keep == 0 {
        return Vec::new();
    }
    let mut regular_indices: Vec<usize> = store
        .backups
        .iter()
        .enumerate()
        .filter(|(_, b)| b.game_id == game_id && b.reason != "safety-pre-restore")
        .map(|(i, _)| i)
        .collect();
    if regular_indices.len() <= max_keep {
        return Vec::new();
    }
    // Sort oldest first so we prune oldest regular backups.
    regular_indices.sort_by_key(|&i| store.backups[i].created_at_epoch_secs);
    let to_remove_count = regular_indices.len() - max_keep;
    let mut remove_indices: Vec<usize> =
        regular_indices.into_iter().take(to_remove_count).collect();
    remove_indices.sort_by(|a, b| b.cmp(a));
    let mut removed_paths = Vec::new();
    for idx in remove_indices {
        let removed = store.backups.remove(idx);
        removed_paths.push(PathBuf::from(removed.archive_path));
    }
    removed_paths
}

// Only suggest known locations that actually exist. Never search arbitrary user folders.
fn known_windows_save_path(title: &str, home: &Path, roaming: &Path) -> Option<PathBuf> {
    match title.trim().to_ascii_lowercase().as_str() {
        "apex legends" => Some(home.join("Saved Games/Respawn/Apex")),
        "cyberpunk 2077" => Some(home.join("Saved Games/CD Projekt Red/Cyberpunk 2077")),
        "elden ring" => Some(roaming.join("EldenRing")),
        "stardew valley" => Some(roaming.join("StardewValley/Saves")),
        "hades" => Some(home.join("Saved Games/Hades")),
        _ => None,
    }
}

fn detected_folder(game: &gcc_core::GameEntry) -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let candidate = {
        let home = PathBuf::from(std::env::var_os("USERPROFILE")?);
        let roaming = PathBuf::from(std::env::var_os("APPDATA")?);
        known_windows_save_path(&game.title, &home, &roaming)
    };
    #[cfg(target_os = "linux")]
    let candidate = {
        if game.provider_game_id.provider != gcc_core::ProviderId::Steam {
            return None;
        }
        let app_id = &game.provider_game_id.external_id;
        if app_id.is_empty() || !app_id.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let install = Path::new(game.install_directory.as_deref()?);
        let steamapps = install.parent()?.parent()?;
        let home = steamapps
            .join("compatdata")
            .join(app_id)
            .join("pfx/drive_c/users/steamuser");
        known_windows_save_path(&game.title, &home, &home.join("AppData/Roaming"))
    };
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    let candidate: Option<PathBuf> = None;
    candidate.filter(|p| p.is_dir())
}

fn same_existing_folder(left: &Path, right: &Path) -> bool {
    let (Ok(left), Ok(right)) = (fs::canonicalize(left), fs::canonicalize(right)) else {
        return false;
    };
    #[cfg(windows)]
    {
        left.to_string_lossy()
            .eq_ignore_ascii_case(&right.to_string_lossy())
    }
    #[cfg(not(windows))]
    {
        left == right
    }
}

fn sync_detected_folders(store: &mut SaveManagerStore, games: &[gcc_core::GameEntry]) -> bool {
    let mut changed = false;
    for game in games {
        let Some(path) = detected_folder(game) else {
            continue;
        };
        let id = game.id.to_string();
        if store.ignored_detected.contains(&id) {
            continue;
        }
        if store.configs.iter().any(|c| c.game_id == id) {
            continue;
        }
        // Older builds used a Steam app ID for the Apex suggestion. Keep its history.
        if let Some(old) = store.configs.iter_mut().find(|c| {
            c.source == "detected" && same_existing_folder(Path::new(&c.folder_path), &path)
        }) {
            let old_id = std::mem::replace(&mut old.game_id, id.clone());
            old.game_title = game.title.clone();
            for backup in &mut store.backups {
                if backup.game_id == old_id {
                    backup.game_id = id.clone();
                }
            }
        } else if store
            .configs
            .iter()
            .any(|c| same_existing_folder(Path::new(&c.folder_path), &path))
        {
            continue;
        } else {
            store.configs.push(SaveFolderConfig {
                game_id: id,
                game_title: game.title.clone(),
                folder_path: path.display().to_string(),
                source: "detected".into(),
                auto_backup_on_exit: false,
                auto_backup_before_launch: false,
                retention_count: 5,
            });
        }
        changed = true;
    }
    changed
}

fn build_state() -> Result<SaveManagerState, String> {
    let mut store = load_store()?;
    store
        .backups
        .sort_by(|a, b| b.created_at_epoch_secs.cmp(&a.created_at_epoch_secs));
    Ok(SaveManagerState {
        backup_root: backup_root().display().to_string(),
        configs: store.configs,
        backups: store.backups,
        unsupported_note: "Known local folders are suggested when present. Link other folders manually and enable automatic backups per game. Online progress stays on the game service.".into(),
    })
}

fn create_backup_internal(
    store: &mut SaveManagerStore,
    config: &SaveFolderConfig,
    reason: &str,
) -> Result<(SaveBackupRecord, Vec<PathBuf>), String> {
    create_backup_at_root(store, config, reason, &backup_root())
}

fn create_backup_at_root(
    store: &mut SaveManagerStore,
    config: &SaveFolderConfig,
    reason: &str,
    root: &Path,
) -> Result<(SaveBackupRecord, Vec<PathBuf>), String> {
    let id = format!("bkp-{}", &uuid::Uuid::new_v4().simple().to_string()[..10]);
    let ts = now_epoch_secs();
    let safe_game: String = config
        .game_id
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let destination = root.join(&safe_game);
    fs::create_dir_all(&destination)
        .map_err(|e| map_io_error("Could not prepare backup directory", e))?;
    let source = fs::canonicalize(&config.folder_path)
        .map_err(|e| map_io_error("Could not resolve save folder", e))?;
    let resolved_destination = fs::canonicalize(&destination)
        .map_err(|e| map_io_error("Could not resolve backup directory", e))?;
    if resolved_destination.starts_with(&source) {
        return Err("The backup directory must be outside the save folder.".into());
    }
    let archive_path = destination.join(format!("{ts}-{reason}-{id}.gccsave.gz"));
    let (archive_size_bytes, file_count, sha256) = create_archive_from_folder(
        Path::new(&config.folder_path),
        &archive_path,
        &config.game_id,
        &config.game_title,
    )?;
    // Never prune a good version in favor of an empty or unreadable automatic backup.
    if file_count == 0 && reason.starts_with("auto-") {
        let _ = fs::remove_file(&archive_path);
        return Err("The save folder is empty. Existing backups were kept.".into());
    }
    if let Err(error) = read_and_validate_archive(&archive_path, Some(&sha256)) {
        let _ = fs::remove_file(&archive_path);
        return Err(format!("New backup failed verification: {error}"));
    }
    let record = SaveBackupRecord {
        id,
        game_id: config.game_id.clone(),
        game_title: config.game_title.clone(),
        archive_path: archive_path.display().to_string(),
        archive_size_bytes,
        file_count,
        created_at_epoch_secs: ts,
        reason: reason.to_owned(),
        sha256,
    };
    store.backups.push(record.clone());
    let pruned = if reason != "safety-pre-restore" {
        apply_retention(store, &config.game_id, config.retention_count)
    } else {
        Vec::new()
    };
    Ok((record, pruned))
}

fn persist_then_prune(store: &SaveManagerStore, pruned: Vec<PathBuf>) -> Result<(), String> {
    // Never remove an archive while the on-disk index still references it.
    save_store(store)?;
    for path in pruned {
        if let Err(error) = fs::remove_file(&path) {
            eprintln!(
                "Could not remove expired backup '{}': {error}",
                path.display()
            );
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn get_save_manager_state(app: tauri::AppHandle) -> Result<SaveManagerState, String> {
    run_save_task(move || get_save_manager_state_inner(app)).await
}

fn get_save_manager_state_inner(app: tauri::AppHandle) -> Result<SaveManagerState, String> {
    let _guard = lock_save_operations()?;
    let games = super::games::database_for_app(&app)?
        .get_all_games()
        .map_err(|e| e.to_string())?;
    let mut store = load_store()?;
    if sync_detected_folders(&mut store, &games) {
        save_store(&store)?;
    }
    build_state()
}

#[tauri::command]
pub async fn register_save_folder(
    game_id: String,
    game_title: String,
    folder_path: String,
    auto_backup_on_exit: bool,
    auto_backup_before_launch: Option<bool>,
    retention_count: usize,
) -> Result<SaveManagerState, String> {
    run_save_task(move || {
        register_save_folder_inner(
            game_id,
            game_title,
            folder_path,
            auto_backup_on_exit,
            auto_backup_before_launch,
            retention_count,
        )
    })
    .await
}

fn register_save_folder_inner(
    game_id: String,
    game_title: String,
    folder_path: String,
    auto_backup_on_exit: bool,
    auto_backup_before_launch: Option<bool>,
    retention_count: usize,
) -> Result<SaveManagerState, String> {
    let _guard = lock_save_operations()?;
    let title = game_title.trim();
    let folder = PathBuf::from(folder_path.trim());
    if title.is_empty() {
        return Err("Enter a game title.".into());
    }
    if !folder.is_dir() {
        return Err(format!(
            "Save folder does not exist or is not a directory: '{}'.",
            folder.display()
        ));
    }
    let id = if game_id.trim().is_empty() {
        format!("manual-{}", &uuid::Uuid::new_v4().simple().to_string()[..8])
    } else {
        game_id.trim().to_owned()
    };
    let retention = retention_count.clamp(1, 50);
    let mut store = load_store()?;
    if let Some(existing) = store.configs.iter_mut().find(|c| c.game_id == id) {
        existing.game_title = title.to_owned();
        existing.folder_path = folder.display().to_string();
        existing.auto_backup_on_exit = auto_backup_on_exit;
        if let Some(enabled) = auto_backup_before_launch {
            existing.auto_backup_before_launch = enabled;
        }
        existing.retention_count = retention;
    } else {
        store.configs.push(SaveFolderConfig {
            game_id: id.clone(),
            game_title: title.to_owned(),
            folder_path: folder.display().to_string(),
            source: "manual".into(),
            auto_backup_on_exit,
            auto_backup_before_launch: auto_backup_before_launch.unwrap_or(false),
            retention_count: retention,
        });
    }
    store.ignored_detected.retain(|ignored| ignored != &id);
    save_store(&store)?;
    build_state()
}

#[tauri::command]
pub async fn remove_save_folder(game_id: String) -> Result<SaveManagerState, String> {
    run_save_task(move || remove_save_folder_inner(game_id)).await
}

fn remove_save_folder_inner(game_id: String) -> Result<SaveManagerState, String> {
    let _guard = lock_save_operations()?;
    let mut store = load_store()?;
    if store
        .configs
        .iter()
        .any(|c| c.game_id == game_id && c.source == "detected")
    {
        store.ignored_detected.push(game_id.clone());
    }
    store.configs.retain(|c| c.game_id != game_id);
    save_store(&store)?;
    build_state()
}

#[tauri::command]
pub async fn set_save_protection(
    game_id: String,
    before_launch: bool,
    after_exit: bool,
    retention_count: usize,
) -> Result<SaveManagerState, String> {
    run_save_task(move || {
        set_save_protection_inner(game_id, before_launch, after_exit, retention_count)
    })
    .await
}

fn set_save_protection_inner(
    game_id: String,
    before_launch: bool,
    after_exit: bool,
    retention_count: usize,
) -> Result<SaveManagerState, String> {
    let _guard = lock_save_operations()?;
    let mut store = load_store()?;
    let config = store
        .configs
        .iter_mut()
        .find(|c| c.game_id == game_id)
        .ok_or_else(|| "Save folder configuration not found.".to_owned())?;
    config.auto_backup_before_launch = before_launch;
    config.auto_backup_on_exit = after_exit;
    config.retention_count = retention_count.clamp(1, 50);
    save_store(&store)?;
    build_state()
}

#[tauri::command]
pub async fn link_save_folder(
    app: tauri::AppHandle,
    old_id: String,
    game_id: gcc_core::GameId,
) -> Result<SaveManagerState, String> {
    run_save_task(move || link_save_folder_inner(app, old_id, game_id)).await
}

fn link_save_folder_inner(
    app: tauri::AppHandle,
    old_id: String,
    game_id: gcc_core::GameId,
) -> Result<SaveManagerState, String> {
    let games = super::games::database_for_app(&app)?
        .get_all_games()
        .map_err(|e| e.to_string())?;
    let game = games
        .iter()
        .find(|g| g.id == game_id)
        .ok_or("Library game not found.")?;
    let _guard = lock_save_operations()?;
    let mut store = load_store()?;
    let id = game_id.to_string();
    if store.configs.iter().any(|c| c.game_id == id) {
        return Err("That game already has a save folder registered.".into());
    }
    let config = store
        .configs
        .iter_mut()
        .find(|c| c.game_id == old_id && c.source == "manual" && c.game_id.starts_with("manual-"))
        .ok_or("Only unlinked manual save folders can be linked.")?;
    config.game_id = id.clone();
    config.game_title = game.title.clone();
    for backup in &mut store.backups {
        if backup.game_id == old_id {
            backup.game_id = id.clone();
            backup.game_title = game.title.clone();
        }
    }
    save_store(&store)?;
    build_state()
}

#[tauri::command]
pub async fn create_save_backup(game_id: String) -> Result<SaveManagerState, String> {
    run_save_task(move || create_save_backup_inner(game_id)).await
}

fn create_save_backup_inner(game_id: String) -> Result<SaveManagerState, String> {
    let _guard = lock_save_operations()?;
    let mut store = load_store()?;
    let config = store
        .configs
        .iter()
        .find(|c| c.game_id == game_id)
        .cloned()
        .ok_or_else(|| "Save folder configuration not found.".to_owned())?;
    let (_, pruned) = create_backup_internal(&mut store, &config, "manual")?;
    persist_then_prune(&store, pruned)?;
    build_state()
}

/// Hook for verified game exit — creates an automatic backup if opted in.
#[tauri::command]
pub fn auto_backup_on_game_exit(game_id: String) -> Result<Option<SaveBackupRecord>, String> {
    automatic_backup(&game_id, false)
}

pub(super) fn automatic_backup(
    game_id: &str,
    before_launch: bool,
) -> Result<Option<SaveBackupRecord>, String> {
    let _guard = lock_save_operations()?;
    let mut store = load_store()?;
    let Some(config) = store
        .configs
        .iter()
        .find(|c| {
            c.game_id == game_id
                && if before_launch {
                    c.auto_backup_before_launch
                } else {
                    c.auto_backup_on_exit
                }
        })
        .cloned()
    else {
        return Ok(None);
    };
    let reason = if before_launch {
        "auto-launch"
    } else {
        "auto-exit"
    };
    let (record, pruned) = create_backup_internal(&mut store, &config, reason)?;
    persist_then_prune(&store, pruned)?;
    Ok(Some(record))
}

#[tauri::command]
pub async fn restore_save_backup(
    app: tauri::AppHandle,
    backup_id: String,
) -> Result<SaveManagerState, String> {
    run_save_task(move || restore_save_backup_inner(app, backup_id)).await
}

fn restore_save_backup_inner(
    app: tauri::AppHandle,
    backup_id: String,
) -> Result<SaveManagerState, String> {
    let _guard = lock_save_operations()?;
    let mut store = load_store()?;
    let backup = store
        .backups
        .iter()
        .find(|b| b.id == backup_id)
        .cloned()
        .ok_or_else(|| "Backup record not found.".to_owned())?;
    let config = store
        .configs
        .iter()
        .find(|c| c.game_id == backup.game_id)
        .cloned()
        .ok_or_else(|| {
            "Original save folder is no longer registered. Re-add it first.".to_owned()
        })?;

    if let Ok(game_id) = config.game_id.parse::<gcc_core::GameId>() {
        let sessions = super::games::database_for_app(&app)?
            .get_sessions(Some(&game_id))
            .map_err(|e| e.to_string())?;
        if sessions
            .iter()
            .any(|s| s.status == gcc_core::GameSessionStatus::Running)
        {
            return Err("Close the game before restoring its saves.".into());
        }
    }

    // Validate archive BEFORE touching the current save folder.
    let _ = read_and_validate_archive(Path::new(&backup.archive_path), Some(&backup.sha256))?;

    // Create automatic safety backup of the current folder if it exists.
    let target = Path::new(&config.folder_path);
    if target.is_dir() {
        create_backup_internal(&mut store, &config, "safety-pre-restore")?;
        // Record the recovery archive before modifying any current save files.
        save_store(&store)?;
    }

    restore_archive_to_folder(
        Path::new(&backup.archive_path),
        Some(&backup.sha256),
        target,
    )?;
    save_store(&store)?;
    build_state()
}

#[tauri::command]
pub async fn delete_save_backup(backup_id: String) -> Result<SaveManagerState, String> {
    run_save_task(move || delete_save_backup_inner(backup_id)).await
}

fn delete_save_backup_inner(backup_id: String) -> Result<SaveManagerState, String> {
    let _guard = lock_save_operations()?;
    let mut store = load_store()?;
    if let Some(pos) = store.backups.iter().position(|b| b.id == backup_id) {
        let removed = store.backups.remove(pos);
        save_store(&store)?;
        let _ = fs::remove_file(removed.archive_path);
    }
    build_state()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("gcc-save-{label}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn remove_test_dir(dir: &Path) {
        let root = fs::canonicalize(std::env::temp_dir()).unwrap();
        let target = fs::canonicalize(dir).unwrap();
        assert!(target.parent() == Some(root.as_path()));
        assert!(target
            .file_name()
            .unwrap()
            .to_string_lossy()
            .starts_with("gcc-save-"));
        fs::remove_dir_all(target).unwrap();
    }

    #[test]
    fn known_save_locations_are_explicit_and_unknown_games_are_not_guessed() {
        let home = Path::new("home");
        let roaming = Path::new("roaming");
        assert_eq!(
            known_windows_save_path(" Apex Legends ", home, roaming),
            Some(home.join("Saved Games/Respawn/Apex"))
        );
        assert_eq!(
            known_windows_save_path("Elden Ring", home, roaming),
            Some(roaming.join("EldenRing"))
        );
        assert!(known_windows_save_path("Apex Legends Test", home, roaming).is_none());
    }

    #[test]
    fn existing_folder_comparison_resolves_path_aliases() {
        let root = temp_dir("folder-alias");
        let folder = root.join("saves");
        fs::create_dir_all(&folder).unwrap();
        assert!(same_existing_folder(&folder, &root.join(".").join("saves")));
        assert!(!same_existing_folder(&folder, &root.join("missing")));
        remove_test_dir(&root);
    }

    #[test]
    fn older_configs_default_to_no_prelaunch_backup() {
        let config: SaveFolderConfig = serde_json::from_str(r#"{"game_id":"g1","game_title":"Test","folder_path":"saves","source":"manual","auto_backup_on_exit":true,"retention_count":5}"#).unwrap();
        assert!(config.auto_backup_on_exit);
        assert!(!config.auto_backup_before_launch);
        let store: SaveManagerStore =
            serde_json::from_str(r#"{"configs":[],"backups":[]}"#).unwrap();
        assert!(store.ignored_detected.is_empty());
    }

    #[test]
    fn automatic_archives_are_verified_and_empty_saves_do_not_prune() {
        let root = temp_dir("automatic");
        let saves = root.join("saves");
        fs::create_dir_all(&saves).unwrap();
        fs::write(saves.join("slot.dat"), b"level=42").unwrap();
        let config = SaveFolderConfig {
            game_id: "g1".into(),
            game_title: "Test".into(),
            folder_path: saves.display().to_string(),
            source: "manual".into(),
            auto_backup_on_exit: true,
            auto_backup_before_launch: true,
            retention_count: 1,
        };
        let mut store = SaveManagerStore::default();
        let (record, _) =
            create_backup_at_root(&mut store, &config, "auto-launch", &root.join("backups"))
                .unwrap();
        assert_eq!(record.reason, "auto-launch");
        assert!(
            read_and_validate_archive(Path::new(&record.archive_path), Some(&record.sha256))
                .is_ok()
        );
        fs::remove_file(saves.join("slot.dat")).unwrap();
        assert!(
            create_backup_at_root(&mut store, &config, "auto-exit", &root.join("backups"))
                .unwrap_err()
                .contains("empty")
        );
        assert_eq!(store.backups.len(), 1);
        assert!(Path::new(&record.archive_path).is_file());
        assert!(
            create_backup_at_root(&mut store, &config, "auto-launch", &saves.join("backups"))
                .unwrap_err()
                .contains("outside")
        );
        remove_test_dir(&root);
    }

    #[test]
    fn archive_reads_are_bounded() {
        assert_eq!(read_bounded(&b"abcd"[..], 4).unwrap(), b"abcd");
        assert!(read_bounded(&b"abcde"[..], 4).is_err());
        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(b"abcdefgh").unwrap();
        let compressed = encoder.finish().unwrap();
        assert!(read_bounded(GzDecoder::new(compressed.as_slice()), 4).is_err());
    }

    #[test]
    fn invalid_index_is_reported_and_preserved() {
        let root = temp_dir("invalid-index");
        let index = root.join("save_manager.json");
        assert!(load_store_at(&index).unwrap().backups.is_empty());
        fs::write(&index, b"{broken").unwrap();
        assert!(load_store_at(&index)
            .unwrap_err()
            .contains("left unchanged"));
        assert_eq!(fs::read(&index).unwrap(), b"{broken");
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_path_traversal_and_absolute_paths() {
        assert!(validate_relative_path("../evil.txt").is_err());
        assert!(validate_relative_path("a/../../b.txt").is_err());
        assert!(validate_relative_path("/etc/passwd").is_err());
        assert!(validate_relative_path(r"\windows\system32").is_err());
        assert!(validate_relative_path(r"C:\secret\save.dat").is_err());
        assert!(validate_relative_path("slot1\0.sav").is_err());
        assert!(validate_relative_path("slot1/save.dat:stream").is_err());
        assert!(validate_relative_path("slot1/progress.sav").is_ok());
    }

    #[test]
    fn backup_and_restore_round_trip_with_integrity_check() {
        let root = temp_dir("roundtrip");
        let save_dir = root.join("saves");
        fs::create_dir_all(save_dir.join("slot1")).unwrap();
        fs::write(save_dir.join("slot1/progress.sav"), b"level=42").unwrap();
        let archive = root.join("backup.gccsave.gz");

        let (size, count, sha) =
            create_archive_from_folder(&save_dir, &archive, "g1", "Test Game").unwrap();
        assert!(size > 0);
        assert_eq!(count, 1);

        // Overwrite save file and restore from archive.
        fs::write(save_dir.join("slot1/progress.sav"), b"level=1").unwrap();
        let restored = restore_archive_to_folder(&archive, Some(&sha), &save_dir).unwrap();
        assert_eq!(restored, 1);
        assert_eq!(
            fs::read(save_dir.join("slot1/progress.sav")).unwrap(),
            b"level=42"
        );
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn rejects_corrupted_archive_before_modifying_saves() {
        let root = temp_dir("corrupt");
        let save_dir = root.join("saves");
        fs::create_dir_all(&save_dir).unwrap();
        fs::write(save_dir.join("save.dat"), b"original").unwrap();
        let archive = root.join("backup.gccsave.gz");
        let (_, _, sha) = create_archive_from_folder(&save_dir, &archive, "g1", "Test").unwrap();

        // Corrupt one byte of the compressed archive.
        let mut bytes = fs::read(&archive).unwrap();
        let last = bytes.len() - 1;
        bytes[last] ^= 0xFF;
        fs::write(&archive, bytes).unwrap();

        let err = restore_archive_to_folder(&archive, Some(&sha), &save_dir).unwrap_err();
        assert!(err.contains("SHA-256 mismatch") || err.contains("corrupt"));
        assert_eq!(fs::read(save_dir.join("save.dat")).unwrap(), b"original");
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn missing_folder_returns_clear_error() {
        let root = temp_dir("missing");
        let missing = root.join("does-not-exist");
        let archive = root.join("backup.gccsave.gz");
        let err = create_archive_from_folder(&missing, &archive, "g1", "Test").unwrap_err();
        assert!(err.contains("does not exist"));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn retention_prunes_oldest_regular_but_keeps_safety_backups() {
        let root = temp_dir("retention");
        let make_rec = |id: &str, ts: u64, reason: &str| {
            let p = root.join(format!("{id}.gz"));
            fs::write(&p, b"x").unwrap();
            SaveBackupRecord {
                id: id.into(),
                game_id: "g1".into(),
                game_title: "Test".into(),
                archive_path: p.display().to_string(),
                archive_size_bytes: 1,
                file_count: 1,
                created_at_epoch_secs: ts,
                reason: reason.into(),
                sha256: "0".into(),
            }
        };
        let mut store = SaveManagerStore {
            configs: Vec::new(),
            backups: vec![
                make_rec("old", 1, "manual"),
                make_rec("safety", 2, "safety-pre-restore"),
                make_rec("mid", 3, "manual"),
                make_rec("new", 4, "auto-exit"),
            ],
            ..Default::default()
        };
        let pruned = apply_retention(&mut store, "g1", 2);
        assert_eq!(pruned, vec![root.join("old.gz")]);
        assert!(
            root.join("old.gz").exists(),
            "index must be persisted before deleting archives"
        );
        let ids: Vec<&str> = store.backups.iter().map(|b| b.id.as_str()).collect();
        assert!(ids.contains(&"safety"));
        assert!(ids.contains(&"mid"));
        assert!(ids.contains(&"new"));
        assert!(!ids.contains(&"old"));
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn maps_disk_full_locked_and_permission_errors_clearly() {
        let full = std::io::Error::from_raw_os_error(112);
        assert!(map_io_error("backup", full).contains("insufficient disk space"));
        let locked = std::io::Error::from_raw_os_error(32);
        assert!(map_io_error("backup", locked).contains("locked"));
        let denied = std::io::Error::from_raw_os_error(5);
        assert!(map_io_error("backup", denied).contains("permission denied"));
    }
}
