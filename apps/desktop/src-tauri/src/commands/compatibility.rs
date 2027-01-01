use gcc_core::{CompatibilityRecord, GameId, PlatformId};
use serde::Deserialize;

#[derive(Deserialize)]
struct ProtonSummary {
    tier: String,
}

fn proton_tier(summary: ProtonSummary) -> Option<String> {
    match summary.tier.to_ascii_lowercase().as_str() {
        "platinum" => Some("Platinum".into()),
        "gold" => Some("Gold".into()),
        "silver" => Some("Silver".into()),
        "bronze" => Some("Bronze".into()),
        "borked" => Some("Borked".into()),
        "native" => Some("Native".into()),
        "pending" => Some("Pending".into()),
        _ => None,
    }
}

#[tauri::command]
pub fn get_game_compatibility(
    app: tauri::AppHandle,
    id: GameId,
) -> Result<Vec<CompatibilityRecord>, String> {
    super::games::database_for_app(&app)?
        .get_compatibility(&id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn refresh_game_compatibility(
    app: tauri::AppHandle,
    id: GameId,
) -> Result<CompatibilityRecord, String> {
    let game = super::games::database_for_app(&app)?
        .get_all_games()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|game| game.id == id)
        .ok_or("Game was not found in the local library.")?;
    let steam_id = &game.provider_game_id.external_id;
    if game.platform != PlatformId::Steam
        || steam_id.is_empty()
        || !steam_id.bytes().all(|b| b.is_ascii_digit())
    {
        return Err("No verified Steam app ID is available for this game.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let summary = client
        .get(format!(
            "https://www.protondb.com/api/v1/reports/summaries/{steam_id}.json"
        ))
        .send()
        .await
        .map_err(|e| format!("ProtonDB request failed: {e}"))?
        .error_for_status()
        .map_err(|e| format!("ProtonDB has no available summary: {e}"))?
        .json::<ProtonSummary>()
        .await
        .map_err(|e| format!("Invalid ProtonDB summary: {e}"))?;
    let status = proton_tier(summary).ok_or("Unrecognized ProtonDB rating.")?;
    let record = CompatibilityRecord {
        game_id: id,
        platform: "Linux / Proton".into(),
        status,
        source: "ProtonDB".into(),
        source_url: Some(format!("https://www.protondb.com/app/{steam_id}")),
        checked_at: gcc_database::timestamp_now(),
    };
    super::games::database_for_app(&app)?
        .upsert_compatibility(&record)
        .map_err(|e| format!("Could not save compatibility: {e}"))?;
    Ok(record)
}

/// Store evidence reviewed by the user. ProtonDB summaries contain tiers,
/// so they cannot establish a specific Proton version or a Windows-only claim.
#[tauri::command]
pub fn save_compatibility_evidence(
    app: tauri::AppHandle,
    id: GameId,
    kind: String,
    value: String,
    source_url: String,
) -> Result<CompatibilityRecord, String> {
    let db = super::games::database_for_app(&app)?;
    let game = db
        .get_all_games()
        .map_err(|e| e.to_string())?
        .into_iter()
        .find(|game| game.id == id)
        .ok_or("Game not found.")?;
    let steam_id = &game.provider_game_id.external_id;
    if game.platform != PlatformId::Steam
        || !steam_id.bytes().all(|b| b.is_ascii_digit())
        || steam_id.is_empty()
    {
        return Err("A verified Steam app ID is required.".into());
    }
    let url = reqwest::Url::parse(&source_url).map_err(|_| "Invalid report URL.")?;
    let prefix = format!("/app/{steam_id}");
    if url.scheme() != "https"
        || url.host_str() != Some("www.protondb.com")
        || !(url.path() == prefix || url.path().starts_with(&format!("{prefix}/")))
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("Use the HTTPS ProtonDB page for this Steam app.".into());
    }
    let value = value.trim();
    let platform = match kind.as_str() {
        "proton_version"
            if value.starts_with("Proton")
                && value.len() <= 80
                && value
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || " ._-+".contains(c)) =>
        {
            "Proton version"
        }
        "windows_only" if value == "Windows required" => "Platform evidence",
        "anticheat" if matches!(value, "Supported" | "Unsupported" | "Unknown") => {
            "Anti-cheat evidence"
        }
        _ => return Err("Invalid evidence type or value.".into()),
    };
    let record = CompatibilityRecord {
        game_id: id,
        platform: platform.into(),
        status: value.into(),
        source: "User-reviewed ProtonDB report".into(),
        source_url: Some(url.to_string()),
        checked_at: gcc_database::timestamp_now(),
    };
    db.upsert_compatibility(&record)
        .map_err(|e| e.to_string())?;
    Ok(record)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_known_ratings_only() {
        assert_eq!(
            proton_tier(ProtonSummary {
                tier: "Gold".into()
            })
            .as_deref(),
            Some("Gold")
        );
        assert_eq!(
            proton_tier(ProtonSummary {
                tier: "unexpected".into()
            }),
            None
        );
    }
}
