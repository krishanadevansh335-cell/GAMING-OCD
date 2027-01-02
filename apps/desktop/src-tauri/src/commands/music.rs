use axum::{
    body::Body,
    extract::{Path as AxumPath, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::get,
    Router,
};
use gcc_database::{LocalDatabase, LocalMusicTrackRecord, MusicFolderRecord, MusicPlaylistRecord};
use lofty::prelude::{Accessor, AudioFile, TaggedFileExt};
use lofty::probe::Probe;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::net::Ipv4Addr;
use std::path::{Component, Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, UNIX_EPOCH};
use tauri::Manager;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::task::JoinHandle;
use uuid::Uuid;

const NAVIDROME_KEYRING_SERVICE: &str = "gaming-ocd-navidrome";
const NAVIDROME_KEYRING_ACCOUNT: &str = "api-key";
const SUPPORTED_EXTENSIONS: &[&str] = &["mp3", "flac", "ogg", "opus", "m4a", "wav", "aac", "webm"];
const MAX_SCAN_DEPTH: usize = 6;
const MAX_SCAN_TRACKS: usize = 10_000;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct NavidromeStoredConfig {
    pub server_url: String,
    pub username: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NavidromePublicConfig {
    pub server_url: String,
    pub username: String,
    pub has_api_key: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct NavidromeTestResult {
    pub ok: bool,
    pub server_version: Option<String>,
    pub api_version: Option<String>,
    pub extensions: Vec<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MusicTrack {
    pub id: String,
    pub provider: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: Option<i64>,
    pub format: String,
    pub cover_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct RemotePlaylistSummary {
    pub id: String,
    pub name: String,
    pub track_count: i64,
    pub duration_ms: Option<i64>,
    pub cover_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct MusicSearchResult {
    pub local: Vec<MusicTrack>,
    pub navidrome: Vec<MusicTrack>,
    pub navidrome_error: Option<String>,
}

#[derive(Serialize)]
pub struct MusicActivity {
    track: MusicTrack,
    favorite: bool,
    play_count: i64,
    last_played: Option<String>,
}

#[tauri::command]
pub fn music_activity_list(app: tauri::AppHandle) -> Result<Vec<MusicActivity>, String> {
    Ok(open_db(&app)?
        .list_music_activity()
        .map_err(|e| e.to_string())?
        .into_iter()
        .filter_map(|record| {
            Some(MusicActivity {
                track: serde_json::from_str(&record.track_json).ok()?,
                favorite: record.favorite,
                play_count: record.play_count,
                last_played: record.last_played,
            })
        })
        .collect())
}

#[tauri::command]
pub fn music_activity_record(
    app: tauri::AppHandle,
    track: MusicTrack,
    played: bool,
    favorite: Option<bool>,
) -> Result<(), String> {
    if !matches!(track.provider.as_str(), "local" | "navidrome")
        || track.id.is_empty()
        || track.id.len() > 512
        || track.title.len() > 4096
        || track.artist.len() > 4096
        || track.album.len() > 4096
    {
        return Err("Invalid music track.".into());
    }
    let json = serde_json::to_string(&track).map_err(|e| e.to_string())?;
    open_db(&app)?
        .record_music_activity(&track.provider, &track.id, &json, played, favorite)
        .map_err(|e| e.to_string())
}

struct ProxyState {
    token: String,
    db_path: PathBuf,
    config_path: PathBuf,
    client: reqwest::Client,
}

struct RunningProxy {
    port: u16,
    token: String,
    handle: JoinHandle<()>,
}

static PROXY: OnceLock<Mutex<Option<RunningProxy>>> = OnceLock::new();

fn proxy_slot() -> &'static Mutex<Option<RunningProxy>> {
    PROXY.get_or_init(|| Mutex::new(None))
}

fn db_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("gaming_ocd.sqlite3"))
}

fn navidrome_config_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("navidrome-config.json"))
}

fn open_db(app: &tauri::AppHandle) -> Result<LocalDatabase, String> {
    LocalDatabase::open(db_path(app)?).map_err(|e| e.to_string())
}

pub(super) fn local_track_path(app: &tauri::AppHandle, id: &str) -> Result<PathBuf, String> {
    let db = open_db(app)?;
    let path = db
        .get_local_music_track_path(id)
        .map_err(|e| e.to_string())?
        .ok_or("Track is not in the local music library.")?;
    let root = db
        .get_local_music_track_root(id)
        .map_err(|e| e.to_string())?
        .ok_or("Track folder is no longer in the local music library.")?;
    let root = std::fs::canonicalize(root).map_err(|e| format!("Music folder is missing: {e}"))?;
    let path = std::fs::canonicalize(path).map_err(|e| format!("Track is missing: {e}"))?;
    if !path.starts_with(root) || !path.is_file() {
        return Err("Track is outside its selected music folder or is not a file.".into());
    }
    Ok(path)
}

#[tauri::command]
pub async fn music_local_artwork(
    app: tauri::AppHandle,
    track_id: String,
) -> Result<Option<String>, String> {
    if let Ok(mut cache) = super::music_engine::artwork_cache().lock() {
        if let Some(hit) = cache.get(&track_id) {
            return Ok(Some(hit));
        }
    }
    tokio::task::spawn_blocking(move || {
        use base64::Engine;
        let path = local_track_path(&app, &track_id)?;
        let Ok(audio) = Probe::open(path).and_then(|probe| probe.read()) else {
            return Ok(None);
        };
        let picture = audio
            .primary_tag()
            .or_else(|| audio.first_tag())
            .and_then(|tag| tag.pictures().first());
        let Some(picture) = picture else {
            return Ok(None);
        };
        if picture.data().len() > 1_500_000 {
            return Ok(None);
        }
        let mime = picture.mime_type().map(|m| m.as_str()).unwrap_or("");
        if !matches!(mime, "image/jpeg" | "image/png" | "image/webp") {
            return Ok(None);
        }
        let data_url = format!(
            "data:{mime};base64,{}",
            base64::engine::general_purpose::STANDARD.encode(picture.data())
        );
        if let Ok(mut cache) = super::music_engine::artwork_cache().lock() {
            cache.insert(track_id, data_url.clone());
        }
        Ok(Some(data_url))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn read_navidrome_config_from(path: &Path) -> Result<NavidromeStoredConfig, String> {
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| "Invalid saved Navidrome configuration.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(NavidromeStoredConfig::default()),
        Err(e) => Err(e.to_string()),
    }
}

fn keyring_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(NAVIDROME_KEYRING_SERVICE, NAVIDROME_KEYRING_ACCOUNT)
        .map_err(|e| format!("OS credential store unavailable: {e}"))
}

fn load_navidrome_secret() -> Option<String> {
    keyring_entry().ok()?.get_password().ok()
}

pub fn validate_navidrome_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return Err("Enter your Navidrome server URL.".into());
    }
    let parsed = reqwest::Url::parse(trimmed)
        .map_err(|_| "Enter a valid HTTP or HTTPS server URL.".to_owned())?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Do not embed credentials inside the server URL.".into());
    }
    if parsed.fragment().is_some() || parsed.query().is_some() {
        return Err("Server URL must not contain query parameters or fragments.".into());
    }
    match parsed.scheme() {
        "https" => {}
        "http" => {
            let host = parsed.host_str().unwrap_or("");
            let is_allowed_local = host.eq_ignore_ascii_case("localhost")
                || host == "::1"
                || host == "[::1]"
                || host
                    .parse::<Ipv4Addr>()
                    .is_ok_and(|ip| ip.is_loopback() || ip.is_private());
            if !is_allowed_local {
                return Err(
                    "Plain HTTP is allowed only for localhost or private LAN addresses. Use HTTPS for remote servers."
                        .into(),
                );
            }
        }
        _ => return Err("Server URL must use https:// or local http://.".into()),
    }
    Ok(trimmed.to_owned())
}

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| format!("Could not initialize HTTP client: {e}"))
}

fn subsonic_error_message(payload: &Value) -> Option<String> {
    let resp = payload.get("subsonic-response")?;
    if resp.get("status").and_then(Value::as_str) == Some("ok") {
        return None;
    }
    let err = resp.get("error")?;
    let code = err.get("code").and_then(Value::as_i64).unwrap_or(-1);
    let message = match code {
        40 => "Invalid Navidrome username or password/API key.".to_owned(),
        41 => "Token authentication is not supported by this server.".to_owned(),
        50 => "Account does not have permission for this music action.".to_owned(),
        70 => "Requested item was not found on the server.".to_owned(),
        _ => err
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("Navidrome returned an error.")
            .to_owned(),
    };
    Some(message)
}

fn parse_subsonic_song(song: &Value) -> Option<MusicTrack> {
    let id = song.get("id").and_then(Value::as_str)?.to_owned();
    let title = song
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("Untitled")
        .to_owned();
    let artist = song
        .get("artist")
        .and_then(Value::as_str)
        .unwrap_or("Unknown Artist")
        .to_owned();
    let album = song
        .get("album")
        .and_then(Value::as_str)
        .unwrap_or("Unknown Album")
        .to_owned();
    let duration_ms = song
        .get("duration")
        .and_then(Value::as_i64)
        .map(|sec| sec.saturating_mul(1000));
    let format = song
        .get("suffix")
        .and_then(Value::as_str)
        .unwrap_or("audio")
        .to_ascii_lowercase();
    let cover_id = song
        .get("coverArt")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    Some(MusicTrack {
        id,
        provider: "navidrome".into(),
        title,
        artist,
        album,
        duration_ms,
        format,
        cover_id,
    })
}

fn build_subsonic_url(
    server_url: &str,
    endpoint: &str,
    username: &str,
    secret: &str,
    extra: &[(&str, &str)],
) -> Result<reqwest::Url, String> {
    let base = format!("{server_url}/rest/{endpoint}.view");
    let mut url =
        reqwest::Url::parse(&base).map_err(|_| "Invalid Navidrome server URL.".to_owned())?;
    {
        let mut qp = url.query_pairs_mut();
        qp.append_pair("u", username)
            .append_pair("p", secret)
            .append_pair("v", "1.16.1")
            .append_pair("c", "gaming-ocd");
        for (k, v) in extra {
            qp.append_pair(k, v);
        }
    }
    Ok(url)
}

async fn subsonic_get_json(
    client: &reqwest::Client,
    server_url: &str,
    username: &str,
    secret: &str,
    endpoint: &str,
    extra: &[(&str, &str)],
) -> Result<Value, String> {
    let mut all_extra = vec![("f", "json")];
    all_extra.extend_from_slice(extra);
    let url = build_subsonic_url(server_url, endpoint, username, secret, &all_extra)?;
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Could not reach Navidrome server: {e}"))?;
    if !response.status().is_success() {
        return Err(format!("Navidrome returned HTTP {}.", response.status()));
    }
    let payload: Value = response
        .json()
        .await
        .map_err(|_| "Navidrome returned an invalid JSON response.".to_owned())?;
    if let Some(msg) = subsonic_error_message(&payload) {
        return Err(msg);
    }
    Ok(payload)
}

fn require_navidrome_credentials(
    config_path: &Path,
) -> Result<(NavidromeStoredConfig, String), String> {
    let cfg = read_navidrome_config_from(config_path)?;
    if cfg.server_url.is_empty() || cfg.username.is_empty() {
        return Err("Configure your Navidrome server URL and username first.".into());
    }
    let url = validate_navidrome_url(&cfg.server_url)?;
    let secret = load_navidrome_secret()
        .ok_or("No Navidrome password or API key is saved in the OS credential store.")?;
    Ok((
        NavidromeStoredConfig {
            server_url: url,
            username: cfg.username,
        },
        secret,
    ))
}

#[tauri::command]
pub fn music_get_navidrome_config(app: tauri::AppHandle) -> Result<NavidromePublicConfig, String> {
    let cfg = read_navidrome_config_from(&navidrome_config_path(&app)?)?;
    Ok(NavidromePublicConfig {
        server_url: cfg.server_url,
        username: cfg.username,
        has_api_key: load_navidrome_secret().is_some(),
    })
}

#[tauri::command]
pub fn music_save_navidrome_config(
    app: tauri::AppHandle,
    server_url: String,
    username: String,
    api_key: String,
) -> Result<NavidromePublicConfig, String> {
    let validated_url = validate_navidrome_url(&server_url)?;
    let clean_user = username.trim().to_owned();
    if clean_user.is_empty() {
        return Err("Enter your Navidrome username.".into());
    }
    if !api_key.is_empty() {
        keyring_entry()?
            .set_password(&api_key)
            .map_err(|e| format!("Could not save Navidrome credential in OS store: {e}"))?;
    }
    let stored = NavidromeStoredConfig {
        server_url: validated_url.clone(),
        username: clean_user.clone(),
    };
    let bytes = serde_json::to_vec(&stored).map_err(|e| e.to_string())?;
    std::fs::write(navidrome_config_path(&app)?, bytes).map_err(|e| e.to_string())?;
    Ok(NavidromePublicConfig {
        server_url: validated_url,
        username: clean_user,
        has_api_key: load_navidrome_secret().is_some(),
    })
}

#[tauri::command]
pub fn music_clear_navidrome_secret() -> Result<(), String> {
    match keyring_entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Could not remove Navidrome credential: {e}")),
    }
}

#[tauri::command]
pub async fn music_test_navidrome(app: tauri::AppHandle) -> Result<NavidromeTestResult, String> {
    let (cfg, secret) = require_navidrome_credentials(&navidrome_config_path(&app)?)?;
    let client = http_client()?;
    let ping = match subsonic_get_json(
        &client,
        &cfg.server_url,
        &cfg.username,
        &secret,
        "ping",
        &[],
    )
    .await
    {
        Ok(val) => val,
        Err(msg) => {
            return Ok(NavidromeTestResult {
                ok: false,
                server_version: None,
                api_version: None,
                extensions: Vec::new(),
                message: msg,
            });
        }
    };
    let resp = &ping["subsonic-response"];
    let server_version = resp
        .get("serverVersion")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let api_version = resp
        .get("version")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let mut extensions = Vec::new();
    if let Ok(ext_payload) = subsonic_get_json(
        &client,
        &cfg.server_url,
        &cfg.username,
        &secret,
        "getOpenSubsonicExtensions",
        &[],
    )
    .await
    {
        if let Some(arr) = ext_payload["subsonic-response"]["openSubsonicExtensions"].as_array() {
            for item in arr {
                if let Some(name) = item.get("name").and_then(Value::as_str) {
                    extensions.push(name.to_owned());
                }
            }
        }
    }
    Ok(NavidromeTestResult {
        ok: true,
        server_version,
        api_version,
        extensions,
        message: "Connected to Navidrome/OpenSubsonic server.".into(),
    })
}

fn local_record_to_track(r: LocalMusicTrackRecord) -> MusicTrack {
    MusicTrack {
        id: r.id,
        provider: "local".into(),
        title: r.title,
        artist: r.artist,
        album: r.album,
        duration_ms: r.duration_ms,
        format: r.format,
        cover_id: None,
    }
}

#[tauri::command]
pub async fn music_search(
    app: tauri::AppHandle,
    query: String,
    include_navidrome: bool,
) -> Result<MusicSearchResult, String> {
    let db = open_db(&app)?;
    let local = db
        .list_local_music_tracks(Some(&query))
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(local_record_to_track)
        .collect();

    if !include_navidrome {
        return Ok(MusicSearchResult {
            local,
            navidrome: Vec::new(),
            navidrome_error: None,
        });
    }

    let cfg_path = navidrome_config_path(&app)?;
    let Ok((cfg, secret)) = require_navidrome_credentials(&cfg_path) else {
        return Ok(MusicSearchResult {
            local,
            navidrome: Vec::new(),
            navidrome_error: Some("Navidrome is not configured yet.".into()),
        });
    };
    let client = http_client()?;
    match subsonic_get_json(
        &client,
        &cfg.server_url,
        &cfg.username,
        &secret,
        "search3",
        &[("query", query.trim()), ("songCount", "50")],
    )
    .await
    {
        Ok(payload) => {
            let songs = payload["subsonic-response"]["searchResult3"]["song"]
                .as_array()
                .map(|items| items.iter().filter_map(parse_subsonic_song).collect())
                .unwrap_or_default();
            Ok(MusicSearchResult {
                local,
                navidrome: songs,
                navidrome_error: None,
            })
        }
        Err(msg) => Ok(MusicSearchResult {
            local,
            navidrome: Vec::new(),
            navidrome_error: Some(msg),
        }),
    }
}

#[tauri::command]
pub async fn music_list_navidrome_playlists(
    app: tauri::AppHandle,
) -> Result<Vec<RemotePlaylistSummary>, String> {
    let (cfg, secret) = require_navidrome_credentials(&navidrome_config_path(&app)?)?;
    let client = http_client()?;
    let payload = subsonic_get_json(
        &client,
        &cfg.server_url,
        &cfg.username,
        &secret,
        "getPlaylists",
        &[],
    )
    .await?;
    let list = payload["subsonic-response"]["playlists"]["playlist"]
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|p| {
                    Some(RemotePlaylistSummary {
                        id: p.get("id")?.as_str()?.to_owned(),
                        name: p.get("name")?.as_str()?.to_owned(),
                        track_count: p.get("songCount").and_then(Value::as_i64).unwrap_or(0),
                        duration_ms: p
                            .get("duration")
                            .and_then(Value::as_i64)
                            .map(|sec| sec.saturating_mul(1000)),
                        cover_id: p
                            .get("coverArt")
                            .and_then(Value::as_str)
                            .map(ToOwned::to_owned),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Ok(list)
}

#[tauri::command]
pub async fn music_get_navidrome_playlist_tracks(
    app: tauri::AppHandle,
    playlist_id: String,
) -> Result<Vec<MusicTrack>, String> {
    let (cfg, secret) = require_navidrome_credentials(&navidrome_config_path(&app)?)?;
    let client = http_client()?;
    let payload = subsonic_get_json(
        &client,
        &cfg.server_url,
        &cfg.username,
        &secret,
        "getPlaylist",
        &[("id", playlist_id.trim())],
    )
    .await?;
    let tracks = payload["subsonic-response"]["playlist"]["entry"]
        .as_array()
        .map(|items| items.iter().filter_map(parse_subsonic_song).collect())
        .unwrap_or_default();
    Ok(tracks)
}

// =========================================================================
// Local Folder Provider (Read-Only, Root-Contained)
// =========================================================================

fn is_forbidden_system_root(path: &Path) -> bool {
    let canonical = path.to_string_lossy().to_ascii_lowercase();
    let trimmed = canonical.trim_end_matches(['\\', '/']);
    if trimmed.is_empty() || trimmed == "/" || trimmed.ends_with(':') {
        return true;
    }
    #[cfg(target_os = "windows")]
    {
        let normalized = trimmed.replace('/', "\\");
        if normalized == "c:\\windows"
            || normalized.starts_with("c:\\windows\\")
            || normalized == "c:\\program files"
            || normalized == "c:\\program files (x86)"
        {
            return true;
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        if matches!(
            trimmed,
            "/bin" | "/boot" | "/dev" | "/etc" | "/lib" | "/proc" | "/sys" | "/usr"
        ) {
            return true;
        }
    }
    false
}

fn clean_track_title(stem: &str) -> String {
    let trimmed = stem.trim();
    // Strip leading track numbers like "01 - " or "03. "
    let bytes = trimmed.as_bytes();
    let mut i = 0;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    if i > 0 && i < bytes.len() {
        let rest = trimmed[i..].trim_start();
        if let Some(stripped) = rest
            .strip_prefix('-')
            .or_else(|| rest.strip_prefix('.'))
            .or_else(|| rest.strip_prefix('_'))
        {
            let candidate = stripped.trim();
            if !candidate.is_empty() {
                return candidate.to_owned();
            }
        }
    }
    trimmed.to_owned()
}

fn parse_local_track_metadata(
    root: &Path,
    file: &Path,
    folder_id: i64,
) -> Option<LocalMusicTrackRecord> {
    let ext = file.extension()?.to_str()?.to_ascii_lowercase();
    if !SUPPORTED_EXTENSIONS.contains(&ext.as_str()) {
        return None;
    }
    let stem = file.file_stem()?.to_string_lossy();
    let rel = file.strip_prefix(root).ok()?;
    let components: Vec<String> = rel
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    let (artist, album) = match components.len() {
        len if len >= 3 => (components[len - 3].clone(), components[len - 2].clone()),
        2 => ("Unknown Artist".to_owned(), components[0].clone()),
        _ => ("Unknown Artist".to_owned(), "Local Library".to_owned()),
    };
    let canonical_str = file.to_string_lossy().into_owned();
    let hash = Sha256::digest(canonical_str.as_bytes());
    let id = format!(
        "local-{}",
        hash.iter()
            .take(8)
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
    );
    let modified_at = std::fs::metadata(file)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let mut track = LocalMusicTrackRecord {
        id,
        folder_id,
        file_path: canonical_str,
        title: clean_track_title(&stem),
        artist,
        album,
        duration_ms: None,
        format: ext,
        modified_at,
    };
    // Tags are optional. A damaged or unsupported file still gets a filename
    // fallback in the library and reports a decoding error when played.
    if let Ok(audio) = Probe::open(file).and_then(|probe| probe.read()) {
        track.duration_ms = i64::try_from(audio.properties().duration().as_millis()).ok();
        if let Some(tag) = audio.primary_tag().or_else(|| audio.first_tag()) {
            if let Some(value) = tag.title().filter(|s| !s.trim().is_empty()) {
                track.title = value.into_owned();
            }
            if let Some(value) = tag.artist().filter(|s| !s.trim().is_empty()) {
                track.artist = value.into_owned();
            }
            if let Some(value) = tag.album().filter(|s| !s.trim().is_empty()) {
                track.album = value.into_owned();
            }
        }
    }
    Some(track)
}

fn scan_directory_recursive(
    root: &Path,
    dir: &Path,
    folder_id: i64,
    depth: usize,
    out: &mut Vec<LocalMusicTrackRecord>,
    cached: &HashMap<String, LocalMusicTrackRecord>,
) {
    if depth > MAX_SCAN_DEPTH || out.len() >= MAX_SCAN_TRACKS {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= MAX_SCAN_TRACKS {
            break;
        }
        let path = entry.path();
        let Ok(canonical) = std::fs::canonicalize(&path) else {
            continue;
        };
        // Enforce strict containment inside the approved root (blocks escaping symlinks).
        if !canonical.starts_with(root) {
            continue;
        }
        let Ok(meta) = std::fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        if meta.is_dir() {
            scan_directory_recursive(root, &canonical, folder_id, depth + 1, out, cached);
        } else if meta.is_file() {
            let key = canonical.to_string_lossy();
            let modified = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64);
            let previous = cached
                .get(key.as_ref())
                .filter(|track| Some(track.modified_at) == modified)
                .cloned();
            if let Some(track) =
                previous.or_else(|| parse_local_track_metadata(root, &canonical, folder_id))
            {
                out.push(track);
            }
        }
    }
}

#[tauri::command]
pub fn music_list_folders(app: tauri::AppHandle) -> Result<Vec<MusicFolderRecord>, String> {
    open_db(&app)?
        .list_music_folders()
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn music_add_folder(app: tauri::AppHandle, path: String) -> Result<MusicFolderRecord, String> {
    let raw = PathBuf::from(path.trim());
    if !raw.is_dir() {
        return Err("Select an existing music folder.".into());
    }
    let canonical = std::fs::canonicalize(&raw).map_err(|e| e.to_string())?;
    if is_forbidden_system_root(&canonical) {
        return Err("System root folders cannot be added to the music library.".into());
    }
    let normalized = canonical.to_string_lossy().into_owned();
    let mut db = open_db(&app)?;
    let folder = db
        .add_music_folder(&normalized)
        .map_err(|e| e.to_string())?;
    let mut tracks = Vec::new();
    scan_directory_recursive(
        &canonical,
        &canonical,
        folder.id,
        0,
        &mut tracks,
        &HashMap::new(),
    );
    db.replace_folder_tracks(folder.id, &tracks)
        .map_err(|e| e.to_string())?;
    Ok(folder)
}

#[tauri::command]
pub fn music_remove_folder(app: tauri::AppHandle, folder_id: i64) -> Result<(), String> {
    open_db(&app)?
        .remove_music_folder(folder_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn music_scan_folders(app: tauri::AppHandle) -> Result<usize, String> {
    let mut db = open_db(&app)?;
    let folders = db.list_music_folders().map_err(|e| e.to_string())?;
    let existing = db
        .list_local_music_tracks(None)
        .map_err(|e| e.to_string())?;
    let mut total = 0usize;
    let mut unavailable = 0usize;
    for folder in folders {
        let Ok(canonical) = std::fs::canonicalize(&folder.path) else {
            // Keep the index when a removable or network drive is offline.
            unavailable += 1;
            continue;
        };
        let mut tracks = Vec::new();
        let cached = existing
            .iter()
            .filter(|t| t.folder_id == folder.id)
            .map(|t| (t.file_path.clone(), t.clone()))
            .collect();
        scan_directory_recursive(&canonical, &canonical, folder.id, 0, &mut tracks, &cached);
        total += tracks.len();
        db.replace_folder_tracks(folder.id, &tracks)
            .map_err(|e| e.to_string())?;
    }
    if unavailable > 0 {
        return Err(format!("Scanned {total} tracks. {unavailable} folder(s) were unavailable; their previous index was kept."));
    }
    Ok(total)
}

#[tauri::command]
pub fn music_list_local_tracks(
    app: tauri::AppHandle,
    query: Option<String>,
) -> Result<Vec<MusicTrack>, String> {
    Ok(open_db(&app)?
        .list_local_music_tracks(query.as_deref())
        .map_err(|e| e.to_string())?
        .into_iter()
        .map(local_record_to_track)
        .collect())
}

#[tauri::command]
pub fn music_list_playlists(app: tauri::AppHandle) -> Result<Vec<MusicPlaylistRecord>, String> {
    open_db(&app)?
        .list_music_playlists()
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct PlaylistImportResult {
    playlist: MusicPlaylistRecord,
    matched: usize,
    skipped: usize,
}

fn playlist_path_key(path: &str) -> String {
    let normalized = path.trim().replace('\\', "/");
    if cfg!(target_os = "windows") {
        normalized.to_lowercase()
    } else {
        normalized
    }
}

/// Import only references already present in the user's indexed local library.
#[tauri::command]
pub fn music_import_local_playlist(
    app: tauri::AppHandle,
    name: String,
    contents: String,
) -> Result<PlaylistImportResult, String> {
    if contents.len() > 1_048_576 {
        return Err("Playlist text exceeds 1 MiB.".into());
    }
    let db = open_db(&app)?;
    let indexed = db
        .list_local_music_tracks(None)
        .map_err(|e| e.to_string())?;
    let by_path: HashMap<_, _> = indexed
        .iter()
        .map(|t| (playlist_path_key(&t.file_path), t))
        .collect();
    let entries: Vec<_> = contents
        .lines()
        .map(|l| l.trim().trim_start_matches('\u{feff}'))
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .collect();
    if entries.len() > 5000 {
        return Err("Playlist exceeds 5,000 entries.".into());
    }
    let matches: Vec<_> = entries
        .iter()
        .filter_map(|path| by_path.get(&playlist_path_key(path)).copied())
        .collect();
    if matches.is_empty() {
        return Err(
            "No entries match indexed local files. Use full paths from this library.".into(),
        );
    }
    let playlist = db
        .create_music_playlist(&name, "local")
        .map_err(|e| e.to_string())?;
    for track in &matches {
        if let Err(error) = db.add_track_to_playlist(
            playlist.id,
            "local",
            &track.id,
            &track.title,
            &track.artist,
            &track.album,
            track.duration_ms,
        ) {
            let _ = db.delete_music_playlist(playlist.id);
            return Err(error.to_string());
        }
    }
    Ok(PlaylistImportResult {
        playlist,
        matched: matches.len(),
        skipped: entries.len() - matches.len(),
    })
}

#[tauri::command]
pub fn music_export_local_playlist(
    app: tauri::AppHandle,
    playlist_id: i64,
) -> Result<String, String> {
    let db = open_db(&app)?;
    let playlists = db.list_music_playlists().map_err(|e| e.to_string())?;
    let playlist = playlists
        .iter()
        .find(|p| p.id == playlist_id)
        .ok_or("Playlist not found.")?;
    let mut result = String::from("#EXTM3U\n");
    for item in &playlist.items {
        if item.provider != "local" {
            continue;
        }
        if let Some(path) = db
            .get_local_music_track_path(&item.track_id)
            .map_err(|e| e.to_string())?
        {
            if !path.contains(['\r', '\n']) {
                result.push_str(&path);
                result.push('\n');
            }
        }
    }
    Ok(result)
}

#[tauri::command]
pub fn music_create_playlist(
    app: tauri::AppHandle,
    name: String,
    provider: String,
) -> Result<MusicPlaylistRecord, String> {
    open_db(&app)?
        .create_music_playlist(&name, &provider)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn music_delete_playlist(app: tauri::AppHandle, playlist_id: i64) -> Result<(), String> {
    open_db(&app)?
        .delete_music_playlist(playlist_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn music_add_playlist_item(
    app: tauri::AppHandle,
    playlist_id: i64,
    provider: String,
    track_id: String,
    title: String,
    artist: String,
    album: String,
    duration_ms: Option<i64>,
) -> Result<(), String> {
    open_db(&app)?
        .add_track_to_playlist(
            playlist_id,
            &provider,
            &track_id,
            &title,
            &artist,
            &album,
            duration_ms,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn music_remove_playlist_item(
    app: tauri::AppHandle,
    playlist_id: i64,
    position: i64,
) -> Result<(), String> {
    open_db(&app)?
        .remove_playlist_item(playlist_id, position)
        .map_err(|e| e.to_string())
}

// =========================================================================
// Loopback-Only Axum Proxy (Keeps API Keys Out of WebView URLs)
// =========================================================================

fn content_type_for_ext(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("mp3") => "audio/mpeg",
        Some("flac") => "audio/flac",
        Some("ogg") => "audio/ogg",
        Some("opus") => "audio/ogg; codecs=opus",
        Some("m4a") | Some("aac") => "audio/mp4",
        Some("wav") => "audio/wav",
        Some("webm") => "audio/webm",
        _ => "application/octet-stream",
    }
}

fn parse_byte_range(header_value: &str, total: u64) -> Option<(u64, u64)> {
    let raw = header_value.trim().strip_prefix("bytes=")?;
    let (start_s, end_s) = raw.split_once('-')?;
    if total == 0 {
        return None;
    }
    let start = if start_s.is_empty() {
        let suffix: u64 = end_s.parse().ok()?;
        total.saturating_sub(suffix)
    } else {
        start_s.parse().ok()?
    };
    let end = if start_s.is_empty() || end_s.is_empty() {
        total - 1
    } else {
        end_s.parse::<u64>().ok()?.min(total - 1)
    };
    if start > end || start >= total {
        return None;
    }
    Some((start, end))
}

fn build_proxy_router(state: ProxyState) -> Router {
    Router::new()
        .route("/music/stream/{provider}/{track_id}", get(handle_stream))
        .route("/music/cover/{provider}/{cover_id}", get(handle_cover))
        .with_state(std::sync::Arc::new(state))
}

fn authorized(query: &HashMap<String, String>, expected: &str) -> bool {
    let Some(provided) = query.get("t") else {
        return false;
    };
    if provided.len() != expected.len() {
        return false;
    }
    // Constant-time byte comparison
    provided
        .bytes()
        .zip(expected.bytes())
        .fold(0u8, |acc, (a, b)| acc | (a ^ b))
        == 0
}

async fn handle_stream(
    State(state): State<std::sync::Arc<ProxyState>>,
    AxumPath((provider, track_id)): AxumPath<(String, String)>,
    Query(query): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Response {
    if !authorized(&query, &state.token) {
        return (StatusCode::UNAUTHORIZED, "Unauthorized").into_response();
    }
    match provider.as_str() {
        "local" => serve_local_track(&state.db_path, &track_id, &headers).await,
        "navidrome" => serve_navidrome_stream(&state, &track_id, &headers).await,
        _ => (StatusCode::BAD_REQUEST, "Unsupported provider").into_response(),
    }
}

async fn serve_local_track(db_path: &Path, track_id: &str, headers: &HeaderMap) -> Response {
    let (file_path, folders) = {
        let Ok(db) = LocalDatabase::open(db_path) else {
            return (StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable").into_response();
        };
        let Ok(Some(fp)) = db.get_local_music_track_path(track_id) else {
            return (StatusCode::NOT_FOUND, "Track not found").into_response();
        };
        let Ok(folders) = db.list_music_folders() else {
            return (StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable").into_response();
        };
        (fp, folders)
    };
    let Ok(canonical) = std::fs::canonicalize(&file_path) else {
        return (StatusCode::NOT_FOUND, "Audio file missing").into_response();
    };
    let allowed = folders.iter().any(|f| {
        std::fs::canonicalize(&f.path)
            .map(|root| canonical.starts_with(root))
            .unwrap_or(false)
    });
    if !allowed {
        return (StatusCode::FORBIDDEN, "File outside approved folders").into_response();
    }

    let Ok(mut file) = tokio::fs::File::open(&canonical).await else {
        return (StatusCode::NOT_FOUND, "Could not open audio file").into_response();
    };
    let Ok(meta) = file.metadata().await else {
        return (StatusCode::INTERNAL_SERVER_ERROR, "Metadata unavailable").into_response();
    };
    let total = meta.len();
    let mime = content_type_for_ext(&canonical);

    if let Some(range_hdr) = headers.get(header::RANGE).and_then(|v| v.to_str().ok()) {
        if let Some((start, end)) = parse_byte_range(range_hdr, total) {
            let length = end - start + 1;
            if file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
                return (StatusCode::INTERNAL_SERVER_ERROR, "Seek failed").into_response();
            }
            let limited = file.take(length);
            let stream = tokio_util_reader_stream(limited);
            return Response::builder()
                .status(StatusCode::PARTIAL_CONTENT)
                .header(header::CONTENT_TYPE, mime)
                .header(header::ACCEPT_RANGES, "bytes")
                .header(header::CONTENT_LENGTH, length.to_string())
                .header(
                    header::CONTENT_RANGE,
                    format!("bytes {start}-{end}/{total}"),
                )
                .body(Body::from_stream(stream))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
        }
        return Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{total}"))
            .body(Body::empty())
            .unwrap_or_else(|_| StatusCode::RANGE_NOT_SATISFIABLE.into_response());
    }

    let stream = tokio_util_reader_stream(file);
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, total.to_string())
        .body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn tokio_util_reader_stream<R: tokio::io::AsyncRead + Unpin + Send + 'static>(
    reader: R,
) -> impl futures_util::Stream<Item = Result<Vec<u8>, std::io::Error>> + Send {
    futures_util::stream::unfold(
        (reader, vec![0u8; 64 * 1024]),
        |(mut reader, mut buf)| async move {
            match reader.read(&mut buf).await {
                Ok(0) => None,
                Ok(n) => Some((Ok(buf[..n].to_vec()), (reader, buf))),
                Err(e) => Some((Err(e), (reader, buf))),
            }
        },
    )
}

async fn serve_navidrome_stream(
    state: &ProxyState,
    track_id: &str,
    headers: &HeaderMap,
) -> Response {
    let Ok((cfg, secret)) = require_navidrome_credentials(&state.config_path) else {
        return (StatusCode::SERVICE_UNAVAILABLE, "Navidrome not configured").into_response();
    };
    let Ok(url) = build_subsonic_url(
        &cfg.server_url,
        "stream",
        &cfg.username,
        &secret,
        &[("id", track_id)],
    ) else {
        return (StatusCode::BAD_REQUEST, "Invalid stream URL").into_response();
    };
    let mut req = state.client.get(url);
    if let Some(range) = headers.get(header::RANGE) {
        req = req.header(header::RANGE, range.clone());
    }
    let Ok(upstream) = req.send().await else {
        return (StatusCode::BAD_GATEWAY, "Could not reach Navidrome server").into_response();
    };
    let status =
        StatusCode::from_u16(upstream.status().as_u16()).unwrap_or(StatusCode::BAD_GATEWAY);
    let mut builder = Response::builder().status(status);
    for key in [
        header::CONTENT_TYPE,
        header::CONTENT_LENGTH,
        header::CONTENT_RANGE,
        header::ACCEPT_RANGES,
    ] {
        if let Some(val) = upstream.headers().get(&key) {
            builder = builder.header(key, val.clone());
        }
    }
    let stream = futures_util::stream::unfold(upstream, |mut resp| async move {
        match resp.chunk().await {
            Ok(Some(chunk)) => Some((Ok::<_, std::io::Error>(chunk), resp)),
            Ok(None) => None,
            Err(e) => Some((Err(std::io::Error::other(e.to_string())), resp)),
        }
    });
    builder
        .body(Body::from_stream(stream))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn handle_cover(
    State(state): State<std::sync::Arc<ProxyState>>,
    AxumPath((provider, cover_id)): AxumPath<(String, String)>,
    Query(query): Query<HashMap<String, String>>,
) -> Response {
    if !authorized(&query, &state.token) {
        return (StatusCode::UNAUTHORIZED, "Unauthorized").into_response();
    }
    if provider != "navidrome" {
        return (StatusCode::NOT_FOUND, "Cover not available").into_response();
    }
    let Ok((cfg, secret)) = require_navidrome_credentials(&state.config_path) else {
        return (StatusCode::SERVICE_UNAVAILABLE, "Navidrome not configured").into_response();
    };
    let Ok(url) = build_subsonic_url(
        &cfg.server_url,
        "getCoverArt",
        &cfg.username,
        &secret,
        &[("id", cover_id.as_str()), ("size", "320")],
    ) else {
        return (StatusCode::BAD_REQUEST, "Invalid cover art URL").into_response();
    };
    let Ok(upstream) = state.client.get(url).send().await else {
        return (StatusCode::BAD_GATEWAY, "Could not fetch cover art").into_response();
    };
    if !upstream.status().is_success() {
        return (StatusCode::NOT_FOUND, "Cover art not found").into_response();
    }
    let ct = upstream
        .headers()
        .get(header::CONTENT_TYPE)
        .cloned()
        .unwrap_or_else(|| header::HeaderValue::from_static("image/jpeg"));
    let Ok(bytes) = upstream.bytes().await else {
        return (StatusCode::BAD_GATEWAY, "Could not read cover art").into_response();
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, ct)
        .header(header::CACHE_CONTROL, "private, max-age=3600")
        .body(Body::from(bytes))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

async fn ensure_proxy(app: &tauri::AppHandle) -> Result<(u16, String), String> {
    {
        let guard = proxy_slot()
            .lock()
            .map_err(|_| "Proxy lock poisoned".to_owned())?;
        if let Some(running) = guard.as_ref() {
            return Ok((running.port, running.token.clone()));
        }
    }
    let db = db_path(app)?;
    let cfg = navidrome_config_path(app)?;
    let token = Uuid::new_v4().simple().to_string();
    let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
        .await
        .map_err(|e| format!("Could not bind local audio proxy: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let router = build_proxy_router(ProxyState {
        token: token.clone(),
        db_path: db,
        config_path: cfg,
        client: http_client()?,
    });
    let handle = tokio::spawn(async move {
        let _ = axum::serve(listener, router).await;
    });
    let mut guard = proxy_slot()
        .lock()
        .map_err(|_| "Proxy lock poisoned".to_owned())?;
    *guard = Some(RunningProxy {
        port,
        token: token.clone(),
        handle,
    });
    Ok((port, token))
}

#[tauri::command]
pub async fn music_get_stream_url(
    app: tauri::AppHandle,
    provider: String,
    track_id: String,
) -> Result<String, String> {
    if !matches!(provider.as_str(), "local" | "navidrome") {
        return Err("Unsupported music provider.".into());
    }
    let (port, token) = ensure_proxy(&app).await?;
    Ok(format!(
        "http://127.0.0.1:{port}/music/stream/{provider}/{track_id}?t={token}"
    ))
}

#[tauri::command]
pub async fn music_get_cover_url(
    app: tauri::AppHandle,
    provider: String,
    cover_id: String,
) -> Result<String, String> {
    if provider != "navidrome" {
        return Err("Cover art proxy is only used for Navidrome tracks.".into());
    }
    let (port, token) = ensure_proxy(&app).await?;
    Ok(format!(
        "http://127.0.0.1:{port}/music/cover/{provider}/{cover_id}?t={token}"
    ))
}

pub fn shutdown_proxy() {
    if let Ok(mut guard) = proxy_slot().lock() {
        if let Some(running) = guard.take() {
            running.handle.abort();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playlist_path_keys_normalize_separators() {
        assert_eq!(
            playlist_path_key("  C:\\Music\\song.flac  "),
            playlist_path_key("C:/Music/song.flac")
        );
        assert_ne!(
            playlist_path_key("C:/Music/a.flac"),
            playlist_path_key("C:/Music/b.flac")
        );
    }

    #[test]
    fn navidrome_url_validation_rules() {
        assert!(validate_navidrome_url("https://music.example.com").is_ok());
        assert!(validate_navidrome_url("http://127.0.0.1:4533").is_ok());
        assert!(validate_navidrome_url("http://localhost:4533/").is_ok());
        assert!(validate_navidrome_url("http://192.168.1.50:4533").is_ok());
        assert!(validate_navidrome_url("http://music.example.com").is_err());
        assert!(validate_navidrome_url("https://user:pass@music.example.com").is_err());
        assert!(validate_navidrome_url("https://music.example.com/#frag").is_err());
        assert!(validate_navidrome_url("ftp://127.0.0.1:4533").is_err());
    }

    #[test]
    fn subsonic_parser_handles_unicode_and_error_codes() {
        let song = serde_json::json!({
            "id": "s-1",
            "title": "夜に駆ける",
            "artist": "YOASOBI",
            "album": "THE BOOK",
            "duration": 260,
            "suffix": "FLAC",
            "coverArt": "al-1"
        });
        let parsed = parse_subsonic_song(&song).unwrap();
        assert_eq!(parsed.title, "夜に駆ける");
        assert_eq!(parsed.duration_ms, Some(260_000));
        assert_eq!(parsed.format, "flac");
        assert_eq!(parsed.cover_id.as_deref(), Some("al-1"));

        let err = serde_json::json!({
            "subsonic-response": {
                "status": "failed",
                "error": { "code": 40, "message": "Wrong username or password" }
            }
        });
        assert_eq!(
            subsonic_error_message(&err).as_deref(),
            Some("Invalid Navidrome username or password/API key.")
        );
    }

    #[test]
    fn byte_range_parser_and_clean_titles() {
        assert_eq!(parse_byte_range("bytes=0-9", 100), Some((0, 9)));
        assert_eq!(parse_byte_range("bytes=50-", 100), Some((50, 99)));
        assert_eq!(parse_byte_range("bytes=-10", 100), Some((90, 99)));
        assert_eq!(parse_byte_range("bytes=120-130", 100), None);
        assert_eq!(clean_track_title("01 - Horizon"), "Horizon");
        assert_eq!(clean_track_title("03. Nightfall"), "Nightfall");
    }

    #[tokio::test]
    async fn proxy_rejects_missing_token_and_serves_local_range_requests() {
        let temp = std::env::temp_dir().join(format!("gcc-music-test-{}", Uuid::new_v4().simple()));
        let folder = temp.join("Artist").join("Album");
        std::fs::create_dir_all(&folder).unwrap();
        let file = folder.join("01 - Test.wav");
        std::fs::write(&file, b"0123456789ABCDEF").unwrap();

        let db_file = temp.join("test.sqlite3");
        let mut db = LocalDatabase::open(&db_file).unwrap();
        let canonical_root = std::fs::canonicalize(&temp).unwrap();
        let rec = db
            .add_music_folder(&canonical_root.to_string_lossy())
            .unwrap();
        let mut tracks = Vec::new();
        scan_directory_recursive(
            &canonical_root,
            &canonical_root,
            rec.id,
            0,
            &mut tracks,
            &HashMap::new(),
        );
        assert_eq!(tracks.len(), 1);
        let track_id = tracks[0].id.clone();
        db.replace_folder_tracks(rec.id, &tracks).unwrap();

        let listener = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0))
            .await
            .unwrap();
        let port = listener.local_addr().unwrap().port();
        let router = build_proxy_router(ProxyState {
            token: "secret-tok".into(),
            db_path: db_file,
            config_path: temp.join("nav.json"),
            client: http_client().unwrap(),
        });
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });

        let client = reqwest::Client::new();
        let bad = client
            .get(format!(
                "http://127.0.0.1:{port}/music/stream/local/{track_id}"
            ))
            .send()
            .await
            .unwrap();
        assert_eq!(bad.status(), StatusCode::UNAUTHORIZED);

        let good = client
            .get(format!(
                "http://127.0.0.1:{port}/music/stream/local/{track_id}?t=secret-tok"
            ))
            .header(header::RANGE, "bytes=4-9")
            .send()
            .await
            .unwrap();
        assert_eq!(good.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(good.bytes().await.unwrap().as_ref(), b"456789");

        handle.abort();
        let _ = std::fs::remove_dir_all(&temp);
    }
}
