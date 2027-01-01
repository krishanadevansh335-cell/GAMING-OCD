use base64::{engine::general_purpose::STANDARD, Engine};
use sha2::{Digest, Sha256};
use std::{path::PathBuf, time::Duration};
use tauri::Manager;

const MAX_IMAGE: usize = 5 * 1024 * 1024;

pub(super) fn allowed_url(raw: &str) -> Result<reqwest::Url, String> {
    if raw.len() > 4096 {
        return Err("Artwork URL is too long.".into());
    }
    let url = reqwest::Url::parse(raw).map_err(|_| "Invalid artwork URL.")?;
    let host = url.host_str().unwrap_or_default();
    let trusted = [
        "steamstatic.com",
        "steamcdn-a.akamaihd.net",
        "steamusercontent.com",
        "steampowered.com",
        "epicgames.com",
        "gog-statics.com",
        "gog.com",
    ]
    .iter()
    .any(|domain| host == *domain || host.ends_with(&format!(".{domain}")));
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some_and(|port| port != 443)
        || !trusted
    {
        return Err("Artwork host is not supported for offline caching.".into());
    }
    Ok(url)
}

fn image_mime(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("image/jpeg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("image/webp")
    } else {
        None
    }
}

fn cache_file(root: PathBuf, url: &str) -> PathBuf {
    root.join(format!("{:x}.image", Sha256::digest(url.as_bytes())))
}

fn artwork_root(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("artwork"))
}

fn local_path(root: &std::path::Path, reference: &str) -> Result<PathBuf, String> {
    let hash = reference
        .strip_prefix("onyx-artwork:")
        .ok_or("Invalid local artwork reference.")?;
    if hash.len() != 64 || !hash.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("Invalid local artwork reference.".into());
    }
    Ok(root.join(format!("local-{hash}.image")))
}

#[tauri::command]
pub fn set_game_artwork(
    app: tauri::AppHandle,
    id: gcc_core::GameId,
    kind: String,
    reference: Option<String>,
) -> Result<(), String> {
    if let Some(value) = &reference {
        if value.starts_with("onyx-artwork:") {
            if !local_path(&artwork_root(&app)?, value)?.is_file() {
                return Err("Local artwork was not found.".into());
            }
        } else {
            allowed_url(value)?;
        }
    }
    super::games::database_for_app(&app)?
        .set_artwork_override(&id, &kind, reference.as_deref())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_game_artwork(
    app: tauri::AppHandle,
    id: gcc_core::GameId,
    kind: String,
    data: String,
) -> Result<String, String> {
    if !matches!(kind.as_str(), "cover" | "background") || data.len() > MAX_IMAGE.div_ceil(3) * 4 {
        return Err("Choose a supported image under 5 MiB.".into());
    }
    let bytes = STANDARD.decode(data).map_err(|_| "Invalid image data.")?;
    if bytes.len() > MAX_IMAGE || image_mime(&bytes).is_none() {
        return Err("Choose a PNG, JPEG, GIF or WebP image under 5 MiB.".into());
    }
    let reference = format!("onyx-artwork:{:x}", Sha256::digest(&bytes));
    let root = artwork_root(&app)?;
    let path = local_path(&root, &reference)?;
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    if !path.exists() {
        std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    }
    set_game_artwork(app, id, kind, Some(reference.clone()))?;
    Ok(reference)
}

/// Cache trusted store artwork locally. Redirects and non-image responses are rejected.
#[tauri::command]
pub async fn get_cached_artwork(app: tauri::AppHandle, url: String) -> Result<String, String> {
    if url.starts_with("onyx-artwork:") {
        let path = local_path(&artwork_root(&app)?, &url)?;
        let bytes = std::fs::read(path).map_err(|_| "Local artwork was not found.")?;
        let mime = image_mime(&bytes).ok_or("Unsupported artwork format.")?;
        return Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)));
    }
    let parsed = allowed_url(&url)?;
    let root = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("artwork");
    let path = cache_file(root.clone(), &url);
    if std::fs::metadata(&path).is_ok_and(|meta| meta.len() <= MAX_IMAGE as u64) {
        if let Ok(bytes) = std::fs::read(&path) {
            if bytes.len() <= MAX_IMAGE {
                if let Some(mime) = image_mime(&bytes) {
                    return Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)));
                }
            }
        }
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())?;
    let mut response = client
        .get(parsed)
        .send()
        .await
        .map_err(|_| "Could not download artwork.")?;
    if !response.status().is_success() {
        return Err(format!(
            "Artwork server returned HTTP {}.",
            response.status()
        ));
    }
    if response
        .content_length()
        .is_some_and(|size| size > MAX_IMAGE as u64)
    {
        return Err("Artwork exceeds size limit.".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Could not read artwork.")?
    {
        if bytes.len() + chunk.len() > MAX_IMAGE {
            return Err("Artwork exceeds size limit.".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    let mime = image_mime(&bytes).ok_or("Unsupported artwork format.")?;
    std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    let temp = root.join(format!("{}.tmp", uuid::Uuid::new_v4()));
    std::fs::write(&temp, &bytes).map_err(|e| e.to_string())?;
    if let Err(error) = std::fs::rename(&temp, &path) {
        let _ = std::fs::remove_file(&temp);
        if !path.exists() {
            return Err(error.to_string());
        }
    }
    Ok(format!("data:{mime};base64,{}", STANDARD.encode(bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restricts_hosts_and_formats() {
        assert!(allowed_url("https://cdn.cloudflare.steamstatic.com/a.jpg").is_ok());
        for url in [
            "http://steamstatic.com/a",
            "https://steamstatic.com.evil.test/a",
            "https://user@steamstatic.com/a",
            "https://127.0.0.1/a",
            "https://steamstatic.com:123/a",
        ] {
            assert!(allowed_url(url).is_err(), "{url}");
        }
        assert_eq!(image_mime(b"<svg/>"), None);
        assert_eq!(image_mime(b"\x89PNG\r\n\x1a\n"), Some("image/png"));
        assert_eq!(image_mime(&[0xff, 0xd8, 0xff]), Some("image/jpeg"));
    }

    #[test]
    fn local_artwork_references_cannot_escape_the_cache() {
        let root = std::path::Path::new("artwork");
        let hash = "a".repeat(64);
        assert_eq!(
            local_path(root, &format!("onyx-artwork:{hash}")).unwrap(),
            root.join(format!("local-{hash}.image"))
        );
        for reference in [
            "onyx-artwork:../secret",
            "onyx-artwork:C:\\secret",
            "invalid",
        ] {
            assert!(local_path(root, reference).is_err());
        }
        assert!(local_path(root, &format!("onyx-artwork:{}", "z".repeat(64))).is_err());
    }
}
