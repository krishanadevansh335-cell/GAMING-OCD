use crate::{authenticated, social, ApiError, ApiResult, AppState};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::get,
    Json, Router,
};
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};
use uuid::Uuid;

const TTL: Duration = Duration::from_secs(90);

#[derive(Clone)]
pub(crate) struct Activity {
    data: ActivityInput,
    updated: Instant,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ActivityInput {
    title: String,
    steam_app_id: Option<String>,
    steam_lobby_id: Option<String>,
}

fn valid_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 20
        && value.bytes().all(|b| b.is_ascii_digit())
        && value.parse::<u64>().is_ok_and(|n| n > 0)
}

impl ActivityInput {
    fn valid(&self) -> bool {
        !self.title.trim().is_empty()
            && self.title.chars().count() <= 100
            && self.steam_app_id.as_deref().is_none_or(valid_id)
            && self.steam_lobby_id.as_deref().is_none_or(valid_id)
            && (self.steam_lobby_id.is_none() || self.steam_app_id.is_some())
    }
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/activity", axum::routing::post(publish).delete(clear))
        .route("/v1/activity/{user}", get(read))
}

async fn publish(
    State(s): State<AppState>,
    headers: HeaderMap,
    Json(data): Json<ActivityInput>,
) -> ApiResult<StatusCode> {
    let user = authenticated(&s.db, &headers).await?;
    if !data.valid() {
        return Err(ApiError(StatusCode::BAD_REQUEST, "Invalid game activity."));
    }
    let mut activities = s
        .activities
        .lock()
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Activity unavailable."))?;
    activities.retain(|_, a| a.updated.elapsed() < TTL);
    activities.insert(
        user,
        Activity {
            data,
            updated: Instant::now(),
        },
    );
    Ok(StatusCode::NO_CONTENT)
}

async fn clear(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    let user = authenticated(&s.db, &headers).await?;
    if let Ok(mut activities) = s.activities.lock() {
        activities.remove(&user);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn read(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(user): Path<Uuid>,
) -> ApiResult<Json<Option<ActivityInput>>> {
    let viewer = authenticated(&s.db, &headers).await?;
    if !social::can_see_presence(&s.db, viewer, user)
        .await
        .unwrap_or(false)
    {
        return Err(ApiError(StatusCode::FORBIDDEN, "Activity is private."));
    }
    let online = s.online_users().contains(&user);
    let data = s.activities.lock().ok().and_then(|a| {
        a.get(&user)
            .filter(|entry| online && entry.updated.elapsed() < TTL)
            .map(|entry| entry.data.clone())
    });
    Ok(Json(data))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_join_identifiers() {
        for value in ["", "0", "1/evil", "18446744073709551616", "-1"] {
            assert!(!valid_id(value));
        }
        assert!(valid_id("109482476123456789"));
        let mut data = ActivityInput {
            title: "Game".into(),
            steam_app_id: None,
            steam_lobby_id: Some("123".into()),
        };
        assert!(!data.valid());
        data.steam_app_id = Some("440".into());
        assert!(data.valid());
    }
}
