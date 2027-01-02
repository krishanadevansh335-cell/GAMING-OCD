//! Authorized online music catalog providers (zero-server, zero-scraping).
//!
//! Supported providers:
//! - **Audius** (`https://api.audius.co/v1`): public artist-published catalog, no key required.
//! - **Radio Browser** (`https://de1.api.radio-browser.info/json`): community internet radio, no key required.
//! - **Jamendo** (`https://api.jamendo.com/v3.0`): independent catalog using optional user-supplied
//!   `client_id` stored strictly in the OS credential keyring.
//!
//! Every returned stream/artwork URL is validated (`https://` only, no private/loopback targets).

use reqwest::Url;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::net::IpAddr;
use std::time::Duration;

const AUDIUS_API_BASE: &str = "https://api.audius.co/v1";
const AUDIUS_APP_NAME: &str = "onyx-launcher";
const RADIO_BROWSER_BASE: &str = "https://de1.api.radio-browser.info/json";
const JAMENDO_API_BASE: &str = "https://api.jamendo.com/v3.0/tracks";
const JAMENDO_KEYRING_SERVICE: &str = "gaming-ocd-jamendo";
const JAMENDO_KEYRING_ACCOUNT: &str = "client-id";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OnlineMusicTrack {
    pub id: String,
    pub provider: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration_ms: Option<i64>,
    pub format: String,
    pub cover_id: Option<String>,
    pub artwork_url: Option<String>,
    pub stream_url: String,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct OnlineMusicResponse {
    pub provider: String,
    pub tracks: Vec<OnlineMusicTrack>,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct JamendoPublicConfig {
    pub has_client_id: bool,
}

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .user_agent("ONYX-Launcher/0.1 (gaming-control-center)")
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))
}

fn is_disallowed_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_multicast()
        }
        IpAddr::V6(v6) => v6.is_loopback() || v6.is_unspecified() || v6.is_multicast(),
    }
}

/// Strict outbound URL guard: HTTPS only, rejects localhost & private/link-local hosts.
pub fn validate_https_stream_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 2048 || trimmed.chars().any(char::is_control) {
        return Err("Invalid stream URL.".into());
    }
    let url = Url::parse(trimmed).map_err(|_| "Malformed stream URL.".to_owned())?;
    if url.scheme() != "https" {
        return Err("Only HTTPS streams are permitted.".into());
    }
    let host = url
        .host_str()
        .ok_or_else(|| "Missing stream host.".to_owned())?
        .to_ascii_lowercase();
    if host == "localhost" || host.ends_with(".local") || host.ends_with(".internal") {
        return Err("Local or private stream hosts are blocked.".into());
    }
    if let Ok(ip) = host
        .trim_matches(|c| c == '[' || c == ']')
        .parse::<IpAddr>()
    {
        if is_disallowed_ip(ip) {
            return Err("Private IP stream hosts are blocked.".into());
        }
    }
    Ok(url.to_string())
}

fn safe_optional_https_url(raw: Option<&str>) -> Option<String> {
    raw.and_then(|s| validate_https_stream_url(s).ok())
}

fn parse_audius_tracks(body: &Value) -> Vec<OnlineMusicTrack> {
    let Some(items) = body.get("data").and_then(Value::as_array) else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| {
            let id = item.get("id")?.as_str()?.trim();
            if id.is_empty() {
                return None;
            }
            let title = item
                .get("title")
                .and_then(Value::as_str)
                .unwrap_or("Untitled")
                .trim()
                .to_owned();
            let artist = item
                .pointer("/user/name")
                .and_then(Value::as_str)
                .unwrap_or("Independent Artist")
                .trim()
                .to_owned();
            let duration_ms = item
                .get("duration")
                .and_then(Value::as_i64)
                .filter(|s| *s > 0)
                .map(|s| s * 1000);
            let artwork_url = safe_optional_https_url(
                item.pointer("/artwork/480x480")
                    .or_else(|| item.pointer("/artwork/150x150"))
                    .and_then(Value::as_str),
            );
            let genre = item
                .get("genre")
                .and_then(Value::as_str)
                .map(|g| vec![g.to_owned()])
                .unwrap_or_default();
            let stream_url = validate_https_stream_url(&format!(
                "{AUDIUS_API_BASE}/tracks/{id}/stream?app_name={AUDIUS_APP_NAME}"
            ))
            .ok()?;
            Some(OnlineMusicTrack {
                id: id.to_owned(),
                provider: "audius".into(),
                title,
                artist,
                album: item
                    .get("genre")
                    .and_then(Value::as_str)
                    .unwrap_or("Audius")
                    .to_owned(),
                duration_ms,
                format: "stream".into(),
                cover_id: None,
                artwork_url,
                stream_url,
                tags: genre,
            })
        })
        .collect()
}

fn parse_radio_stations(body: &Value) -> Vec<OnlineMusicTrack> {
    let Some(items) = body.as_array() else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| {
            let id = item.get("stationuuid")?.as_str()?.trim();
            if id.is_empty() {
                return None;
            }
            let stream_raw = item
                .get("url_resolved")
                .or_else(|| item.get("url"))
                .and_then(Value::as_str)?;
            let stream_url = validate_https_stream_url(stream_raw).ok()?;
            let name = item
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("Radio Station")
                .trim()
                .to_owned();
            let country = item
                .get("country")
                .and_then(Value::as_str)
                .unwrap_or("Live Radio")
                .trim();
            let tags_str = item.get("tags").and_then(Value::as_str).unwrap_or("");
            let tags: Vec<String> = tags_str
                .split(',')
                .map(|t| t.trim().to_owned())
                .filter(|t| !t.is_empty())
                .take(4)
                .collect();
            let artwork_url = safe_optional_https_url(item.get("favicon").and_then(Value::as_str));
            Some(OnlineMusicTrack {
                id: id.to_owned(),
                provider: "radio".into(),
                title: name,
                artist: if country.is_empty() {
                    "Live Internet Radio".into()
                } else {
                    format!("Live Radio · {country}")
                },
                album: tags.first().cloned().unwrap_or_else(|| "Radio".into()),
                duration_ms: None,
                format: "radio".into(),
                cover_id: None,
                artwork_url,
                stream_url,
                tags,
            })
        })
        .collect()
}

fn parse_jamendo_tracks(body: &Value) -> Vec<OnlineMusicTrack> {
    let Some(items) = body.get("results").and_then(Value::as_array) else {
        return Vec::new();
    };
    items
        .iter()
        .filter_map(|item| {
            let id = item.get("id")?.as_str()?.trim();
            if id.is_empty() {
                return None;
            }
            let stream_url =
                validate_https_stream_url(item.get("audio").and_then(Value::as_str)?).ok()?;
            let title = item
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("Untitled")
                .trim()
                .to_owned();
            let artist = item
                .get("artist_name")
                .and_then(Value::as_str)
                .unwrap_or("Jamendo Artist")
                .trim()
                .to_owned();
            let album = item
                .get("album_name")
                .and_then(Value::as_str)
                .unwrap_or("Jamendo")
                .trim()
                .to_owned();
            let duration_ms = item
                .get("duration")
                .and_then(Value::as_i64)
                .filter(|s| *s > 0)
                .map(|s| s * 1000);
            let artwork_url = safe_optional_https_url(item.get("image").and_then(Value::as_str));
            Some(OnlineMusicTrack {
                id: id.to_owned(),
                provider: "jamendo".into(),
                title,
                artist,
                album,
                duration_ms,
                format: "mp3".into(),
                cover_id: None,
                artwork_url,
                stream_url,
                tags: Vec::new(),
            })
        })
        .collect()
}

fn jamendo_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(JAMENDO_KEYRING_SERVICE, JAMENDO_KEYRING_ACCOUNT)
        .map_err(|e| format!("OS credential store unavailable: {e}"))
}

fn load_jamendo_client_id() -> Option<String> {
    jamendo_entry()
        .ok()?
        .get_password()
        .ok()
        .filter(|s| !s.trim().is_empty())
}

#[tauri::command]
pub fn music_jamendo_config() -> JamendoPublicConfig {
    JamendoPublicConfig {
        has_client_id: load_jamendo_client_id().is_some(),
    }
}

#[tauri::command]
pub fn music_save_jamendo_key(client_id: String) -> Result<JamendoPublicConfig, String> {
    let trimmed = client_id.trim();
    if trimmed.len() < 4 || trimmed.len() > 128 || trimmed.chars().any(char::is_whitespace) {
        return Err("Enter a valid Jamendo client_id (4–128 characters, no spaces).".into());
    }
    jamendo_entry()?
        .set_password(trimmed)
        .map_err(|e| format!("Could not store Jamendo key: {e}"))?;
    Ok(JamendoPublicConfig {
        has_client_id: true,
    })
}

#[tauri::command]
pub fn music_clear_jamendo_key() -> Result<JamendoPublicConfig, String> {
    let _ = jamendo_entry()?.delete_credential();
    Ok(JamendoPublicConfig {
        has_client_id: false,
    })
}

#[tauri::command]
pub async fn music_online_search(
    provider: String,
    query: String,
    limit: Option<u32>,
) -> Result<OnlineMusicResponse, String> {
    let q = query.trim();
    if q.is_empty() {
        return music_online_trending(provider, None, limit).await;
    }
    let capped = limit.unwrap_or(18).clamp(1, 30);
    let client = http_client()?;

    match provider.as_str() {
        "audius" => {
            let mut url = Url::parse(&format!("{AUDIUS_API_BASE}/tracks/search"))
                .map_err(|e| e.to_string())?;
            url.query_pairs_mut()
                .append_pair("query", q)
                .append_pair("limit", &capped.to_string())
                .append_pair("app_name", AUDIUS_APP_NAME);
            let resp = client
                .get(url)
                .send()
                .await
                .map_err(|e| format!("Audius unreachable: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Audius returned HTTP {}", resp.status()));
            }
            let body: Value = resp.json().await.map_err(|e| e.to_string())?;
            Ok(OnlineMusicResponse {
                provider,
                tracks: parse_audius_tracks(&body),
                message: None,
            })
        }
        "radio" => {
            let mut url = Url::parse(&format!("{RADIO_BROWSER_BASE}/stations/search"))
                .map_err(|e| e.to_string())?;
            url.query_pairs_mut()
                .append_pair("name", q)
                .append_pair("limit", &capped.to_string())
                .append_pair("hidebroken", "true")
                .append_pair("order", "votes")
                .append_pair("reverse", "true");
            let resp = client
                .get(url)
                .send()
                .await
                .map_err(|e| format!("Radio Browser unreachable: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Radio Browser returned HTTP {}", resp.status()));
            }
            let body: Value = resp.json().await.map_err(|e| e.to_string())?;
            Ok(OnlineMusicResponse {
                provider,
                tracks: parse_radio_stations(&body),
                message: None,
            })
        }
        "jamendo" => {
            let Some(client_id) = load_jamendo_client_id() else {
                return Ok(OnlineMusicResponse {
                    provider,
                    tracks: Vec::new(),
                    message: Some(
                        "Add your free Jamendo client_id in Connect Music to enable Jamendo search."
                            .into(),
                    ),
                });
            };
            let mut url = Url::parse(JAMENDO_API_BASE).map_err(|e| e.to_string())?;
            url.query_pairs_mut()
                .append_pair("client_id", &client_id)
                .append_pair("format", "json")
                .append_pair("limit", &capped.to_string())
                .append_pair("namesearch", q);
            let resp = client
                .get(url)
                .send()
                .await
                .map_err(|e| format!("Jamendo unreachable: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Jamendo returned HTTP {}", resp.status()));
            }
            let body: Value = resp.json().await.map_err(|e| e.to_string())?;
            Ok(OnlineMusicResponse {
                provider,
                tracks: parse_jamendo_tracks(&body),
                message: None,
            })
        }
        _ => Err("Unsupported online music provider.".into()),
    }
}

#[tauri::command]
pub async fn music_online_trending(
    provider: String,
    genre: Option<String>,
    limit: Option<u32>,
) -> Result<OnlineMusicResponse, String> {
    let capped = limit.unwrap_or(18).clamp(1, 30);
    let client = http_client()?;

    match provider.as_str() {
        "audius" => {
            let mut url = Url::parse(&format!("{AUDIUS_API_BASE}/tracks/trending"))
                .map_err(|e| e.to_string())?;
            {
                let mut pairs = url.query_pairs_mut();
                pairs
                    .append_pair("limit", &capped.to_string())
                    .append_pair("app_name", AUDIUS_APP_NAME);
                if let Some(g) = genre.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    pairs.append_pair("genre", g);
                }
            }
            let resp = client
                .get(url)
                .send()
                .await
                .map_err(|e| format!("Audius unreachable: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Audius returned HTTP {}", resp.status()));
            }
            let body: Value = resp.json().await.map_err(|e| e.to_string())?;
            Ok(OnlineMusicResponse {
                provider,
                tracks: parse_audius_tracks(&body),
                message: None,
            })
        }
        "radio" => {
            let tag = genre
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("lofi");
            let mut url = Url::parse(&format!("{RADIO_BROWSER_BASE}/stations/search"))
                .map_err(|e| e.to_string())?;
            url.query_pairs_mut()
                .append_pair("tag", tag)
                .append_pair("limit", &capped.to_string())
                .append_pair("hidebroken", "true")
                .append_pair("order", "votes")
                .append_pair("reverse", "true");
            let resp = client
                .get(url)
                .send()
                .await
                .map_err(|e| format!("Radio Browser unreachable: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Radio Browser returned HTTP {}", resp.status()));
            }
            let body: Value = resp.json().await.map_err(|e| e.to_string())?;
            Ok(OnlineMusicResponse {
                provider,
                tracks: parse_radio_stations(&body),
                message: None,
            })
        }
        "jamendo" => {
            let Some(client_id) = load_jamendo_client_id() else {
                return Ok(OnlineMusicResponse {
                    provider,
                    tracks: Vec::new(),
                    message: Some(
                        "Add your free Jamendo client_id in Connect Music to browse Jamendo."
                            .into(),
                    ),
                });
            };
            let mut url = Url::parse(JAMENDO_API_BASE).map_err(|e| e.to_string())?;
            {
                let mut pairs = url.query_pairs_mut();
                pairs
                    .append_pair("client_id", &client_id)
                    .append_pair("format", "json")
                    .append_pair("order", "popularity_week")
                    .append_pair("limit", &capped.to_string());
                if let Some(g) = genre.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    pairs.append_pair("tags", g);
                }
            }
            let resp = client
                .get(url)
                .send()
                .await
                .map_err(|e| format!("Jamendo unreachable: {e}"))?;
            if !resp.status().is_success() {
                return Err(format!("Jamendo returned HTTP {}", resp.status()));
            }
            let body: Value = resp.json().await.map_err(|e| e.to_string())?;
            Ok(OnlineMusicResponse {
                provider,
                tracks: parse_jamendo_tracks(&body),
                message: None,
            })
        }
        _ => Err("Unsupported online music provider.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn validates_https_stream_urls_and_blocks_private_targets() {
        assert!(validate_https_stream_url("https://api.audius.co/v1/tracks/1/stream").is_ok());
        assert!(validate_https_stream_url("http://example.com/a.mp3").is_err());
        assert!(validate_https_stream_url("file:///C:/music.mp3").is_err());
        assert!(validate_https_stream_url("https://127.0.0.1/stream").is_err());
        assert!(validate_https_stream_url("https://192.168.1.5/stream").is_err());
        assert!(validate_https_stream_url("https://localhost/stream").is_err());
        assert!(validate_https_stream_url("https://[::1]/stream").is_err());
    }

    #[test]
    fn parses_audius_radio_and_jamendo_responses() {
        let audius = json!({
            "data": [{
                "id": "abc123",
                "title": "Midnight Drive",
                "duration": 185,
                "genre": "Electronic",
                "user": { "name": "SynthArtist" },
                "artwork": { "480x480": "https://cdn.example.com/cover.jpg" }
            }]
        });
        let parsed = parse_audius_tracks(&audius);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].duration_ms, Some(185_000));
        assert_eq!(parsed[0].provider, "audius");

        let radio = json!([{
            "stationuuid": "rad-1",
            "name": "Nightwave Phonk",
            "country": "Global",
            "tags": "phonk,drift",
            "url_resolved": "https://stream.example.com/phonk",
            "favicon": "http://insecure.example.com/icon.png"
        }]);
        let stations = parse_radio_stations(&radio);
        assert_eq!(stations.len(), 1);
        assert_eq!(stations[0].provider, "radio");
        assert!(stations[0].artwork_url.is_none()); // insecure http favicon rejected

        let jamendo = json!({
            "results": [{
                "id": "99",
                "name": "Quiet Dawn",
                "artist_name": "IndieBand",
                "album_name": "Horizons",
                "duration": 210,
                "audio": "https://mp3d.jamendo.com/track/99.mp3",
                "image": "https://img.jamendo.com/99.jpg"
            }]
        });
        let jtracks = parse_jamendo_tracks(&jamendo);
        assert_eq!(jtracks.len(), 1);
        assert_eq!(jtracks[0].duration_ms, Some(210_000));
    }
}
