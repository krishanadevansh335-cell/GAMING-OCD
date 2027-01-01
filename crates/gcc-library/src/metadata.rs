use gcc_core::GameMetadata;
use serde_json::Value;
use std::time::Duration;

fn steam_image(value: Option<&Value>) -> Option<String> {
    let raw = value?.as_str()?;
    let url = reqwest::Url::parse(raw).ok()?;
    let host = url.host_str()?;
    if url.scheme() != "https"
        || !url.username().is_empty()
        || url.password().is_some()
        || !(host == "steamstatic.com"
            || host.ends_with(".steamstatic.com")
            || host == "steampowered.com"
            || host.ends_with(".steampowered.com")
            || host == "steamusercontent.com"
            || host.ends_with(".steamusercontent.com"))
    {
        return None;
    }
    Some(raw.to_owned())
}

fn strings(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect()
}

pub fn parse_steam_details(
    app_id: &str,
    response: &Value,
    updated_at: i64,
) -> Option<GameMetadata> {
    let entry = response.get(app_id)?;
    if entry.get("success")?.as_bool()? != true {
        return None;
    }
    let data = entry.get("data")?;
    if data.get("type").and_then(Value::as_str) != Some("game") {
        return None;
    }
    let genres = data
        .get("genres")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|g| g.get("description").and_then(Value::as_str))
        .map(str::to_owned)
        .collect();
    let join = |key| {
        let values = strings(data.get(key));
        (!values.is_empty()).then(|| values.join(", "))
    };
    Some(GameMetadata {
        description: data
            .get("short_description")
            .and_then(Value::as_str)
            .map(str::to_owned),
        developer: join("developers"),
        publisher: join("publishers"),
        release_date: data
            .get("release_date")
            .and_then(|v| v.get("date"))
            .and_then(Value::as_str)
            .map(str::to_owned),
        genres,
        cover_art: steam_image(data.get("header_image")),
        cover_is_custom: false,
        background_art: steam_image(data.get("background_raw"))
            .or_else(|| steam_image(data.get("background"))),
        icon_art: None,
        source: Some("Steam Store".into()),
        source_url: Some(format!("https://store.steampowered.com/app/{app_id}/")),
        updated_at: Some(updated_at.to_string()),
    })
}

/// Best-effort public Steam Store details. The endpoint can change or rate-limit.
pub async fn fetch_steam_details(app_id: &str) -> Result<Option<GameMetadata>, String> {
    if app_id.is_empty() || app_id.len() > 10 || !app_id.bytes().all(|b| b.is_ascii_digit()) {
        return Err("Invalid Steam app ID.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| "Could not initialize the Steam Store connection.".to_owned())?;
    let response = client
        .get(format!(
            "https://store.steampowered.com/api/appdetails?appids={app_id}&l=english"
        ))
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "Steam Store timed out. Check your internet connection and retry.".to_owned()
            } else if e.is_connect() {
                "Could not connect to Steam Store. Check internet, DNS, proxy or firewall access, then retry.".to_owned()
            } else {
                "Steam Store request failed. Check your connection and retry.".to_owned()
            }
        })?;
    if response.status() == reqwest::StatusCode::TOO_MANY_REQUESTS {
        return Err("Steam Store is rate limiting requests. Try again later.".into());
    }
    if !response.status().is_success() {
        return Err(format!("Steam Store returned HTTP {}.", response.status()));
    }
    if response.content_length().is_some_and(|n| n > 4_000_000) {
        return Err("Steam Store response is too large.".into());
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|_| "Could not read the Steam Store response. Retry later.".to_owned())?;
    if bytes.len() > 4_000_000 {
        return Err("Steam Store response is too large.".into());
    }
    let json: Value = serde_json::from_slice(&bytes)
        .map_err(|_| "Steam Store returned an unexpected response.".to_owned())?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    Ok(parse_steam_details(app_id, &json, now))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[tokio::test]
    #[ignore = "Requires network access to the public Steam Store"]
    async fn live_steam_store_details() {
        let details = fetch_steam_details("1172470")
            .await
            .expect("Steam request failed")
            .expect("Steam did not return game details");
        assert!(!details.genres.is_empty());
        assert!(details.cover_art.is_some());
        assert!(details.background_art.is_some());
        assert_eq!(details.source.as_deref(), Some("Steam Store"));
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap();
        for url in [details.cover_art, details.background_art]
            .into_iter()
            .flatten()
        {
            let mut response = client
                .get(url)
                .send()
                .await
                .unwrap()
                .error_for_status()
                .unwrap();
            let first = response
                .chunk()
                .await
                .unwrap()
                .expect("Empty artwork response");
            assert!(
                first.starts_with(&[0xff, 0xd8, 0xff])
                    || first.starts_with(b"\x89PNG\r\n\x1a\n")
                    || (first.len() >= 12 && &first[..4] == b"RIFF" && &first[8..12] == b"WEBP")
            );
        }
    }
    #[test]
    fn parses_store_details_and_rejects_untrusted_images() {
        let data = json!({"123":{"success":true,"data":{"type":"game","short_description":"A game",
            "developers":["Studio"],"publishers":["Publisher"],"genres":[{"description":"Action"}],
            "release_date":{"date":"Jan 1, 2024"},"header_image":"https://cdn.cloudflare.steamstatic.com/header.jpg",
            "background_raw":"https://evil.test/image.jpg"}}});
        let metadata = parse_steam_details("123", &data, 42).unwrap();
        assert_eq!(metadata.genres, vec!["Action"]);
        assert_eq!(metadata.developer.as_deref(), Some("Studio"));
        assert!(metadata.cover_art.is_some());
        assert!(metadata.background_art.is_none());
        assert!(parse_steam_details("456", &data, 42).is_none());
    }
}
