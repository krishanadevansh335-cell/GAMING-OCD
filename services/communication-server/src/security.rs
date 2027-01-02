use crate::{authenticated, token_hash, ApiError, ApiResult, AppState};
use axum::{
    extract::{ConnectInfo, Path, Request, State},
    http::{header, HeaderMap, StatusCode},
    middleware::Next,
    response::{IntoResponse, Response},
    routing::get,
    Json, Router,
};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Row};
use std::net::SocketAddr;
use uuid::Uuid;

pub(crate) fn password_permit() -> ApiResult<tokio::sync::OwnedSemaphorePermit> {
    static SLOTS: std::sync::OnceLock<std::sync::Arc<tokio::sync::Semaphore>> =
        std::sync::OnceLock::new();
    SLOTS
        .get_or_init(|| std::sync::Arc::new(tokio::sync::Semaphore::new(4)))
        .clone()
        .try_acquire_owned()
        .map_err(|_| {
            ApiError(
                StatusCode::SERVICE_UNAVAILABLE,
                "Authentication is busy. Try again shortly.",
            )
        })
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/sessions", get(list_sessions))
        .route("/v1/sessions/{id}", axum::routing::delete(revoke_session))
        .route("/v1/privacy", get(get_privacy).post(set_privacy))
}

fn db_error(_: sqlx::Error) -> ApiError {
    ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "Security storage unavailable.",
    )
}

pub(crate) async fn limit(
    db: &PgPool,
    scope: &str,
    key: &str,
    max: i32,
    seconds: i32,
) -> ApiResult<()> {
    let bucket = format!("{scope}:{:x}", Sha256::digest(key.as_bytes()));
    let accepted = sqlx::query_scalar::<_, i32>(
        "INSERT INTO security_rate_limits(bucket,attempts,resets_at) VALUES($1,1,now()+$2::int*interval '1 second') \
         ON CONFLICT(bucket) DO UPDATE SET \
         attempts=CASE WHEN security_rate_limits.resets_at<=now() THEN 1 ELSE security_rate_limits.attempts+1 END, \
         resets_at=CASE WHEN security_rate_limits.resets_at<=now() THEN EXCLUDED.resets_at ELSE security_rate_limits.resets_at END \
         WHERE security_rate_limits.resets_at<=now() OR security_rate_limits.attempts<$3 RETURNING attempts"
    ).bind(bucket).bind(seconds).bind(max).fetch_optional(db).await.map_err(db_error)?;
    if accepted.is_none() {
        return Err(ApiError(
            StatusCode::TOO_MANY_REQUESTS,
            "Too many attempts. Try again later.",
        ));
    }
    Ok(())
}

pub(crate) async fn rate_auth(State(s): State<AppState>, request: Request, next: Next) -> Response {
    let scope = match (request.method().as_str(), request.uri().path()) {
        ("POST", "/v1/auth/login") => Some(("login_ip", 60)),
        ("POST", "/v1/auth/register") => Some(("register_ip", 10)),
        ("POST", "/v1/auth/google") => Some(("google_login_ip", 30)),
        ("GET", "/v1/steam/link/callback") => Some(("steam_callback_ip", 120)),
        _ => None,
    };
    if let Some((scope, max)) = scope {
        // Forwarded headers are deliberately ignored. Configure a trusted proxy
        // integration before using this limiter behind a public reverse proxy.
        let ip = request
            .extensions()
            .get::<ConnectInfo<SocketAddr>>()
            .map(|ConnectInfo(addr)| addr.ip().to_string())
            .unwrap_or_else(|| "unknown".into());
        if let Err(error) = limit(&s.db, scope, &ip, max, 900).await {
            return error.into_response();
        }
    }
    next.run(request).await
}

pub(crate) async fn audit(db: &PgPool, user: Option<Uuid>, event: &str) {
    if sqlx::query("INSERT INTO security_events(user_id,event_type) VALUES($1,$2)")
        .bind(user)
        .bind(event)
        .execute(db)
        .await
        .is_err()
    {
        tracing::warn!("Could not record security event");
    }
}

fn bearer(headers: &HeaderMap) -> &str {
    headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("")
}

async fn list_sessions(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &h).await?;
    let current = token_hash(bearer(&h));
    let rows = sqlx::query("SELECT id,token_hash,created_at::text AS created_at,last_seen_at::text AS last_seen_at,expires_at::text AS expires_at FROM sessions WHERE user_id=$1 AND revoked_at IS NULL AND expires_at>now() ORDER BY last_seen_at DESC")
        .bind(user).fetch_all(&s.db).await.map_err(db_error)?;
    Ok(Json(Value::Array(rows.iter().map(|r| json!({
        "id":r.get::<Uuid,_>("id"), "created_at":r.get::<String,_>("created_at"),
        "last_seen_at":r.get::<String,_>("last_seen_at"), "expires_at":r.get::<String,_>("expires_at"),
        "current":r.get::<Vec<u8>,_>("token_hash")==current
    })).collect())))
}

async fn revoke_session(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let user = authenticated(&s.db, &h).await?;
    let current = token_hash(bearer(&h));
    let result = sqlx::query("UPDATE sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2 AND token_hash<>$3 AND revoked_at IS NULL AND expires_at>now()")
        .bind(id).bind(user).bind(current).execute(&s.db).await.map_err(db_error)?;
    if result.rows_affected() != 1 {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "Other active session not found. Use sign out for this session.",
        ));
    }
    audit(&s.db, Some(user), "session_revoked").await;
    Ok(StatusCode::NO_CONTENT)
}

async fn get_privacy(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &h).await?;
    let share: Option<bool> =
        sqlx::query_scalar("SELECT share_presence FROM privacy_settings WHERE user_id=$1")
            .bind(user)
            .fetch_optional(&s.db)
            .await
            .map_err(db_error)?;
    Ok(Json(json!({"share_presence":share.unwrap_or(true)})))
}

#[derive(Deserialize)]
struct PrivacyInput {
    share_presence: bool,
}
async fn set_privacy(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<PrivacyInput>,
) -> ApiResult<StatusCode> {
    let user = authenticated(&s.db, &h).await?;
    sqlx::query("INSERT INTO privacy_settings(user_id,share_presence) VALUES($1,$2) ON CONFLICT(user_id) DO UPDATE SET share_presence=EXCLUDED.share_presence")
        .bind(user).bind(input.share_presence).execute(&s.db).await.map_err(db_error)?;
    audit(&s.db, Some(user), "privacy_updated").await;
    let friends: Vec<Uuid> = sqlx::query_scalar("SELECT CASE WHEN requester_id=$1 THEN addressee_id ELSE requester_id END FROM friendships WHERE state='accepted' AND (requester_id=$1 OR addressee_id=$1)")
        .bind(user).fetch_all(&s.db).await.map_err(db_error)?;
    let event = serde_json::json!({"type":"presence_visibility_changed","user_id":user,"online":input.share_presence && s.online_users().contains(&user)});
    let _ = s.presence.send(gcc_communication::ServerEvent::Social {
        recipients: friends.into_iter().map(|id| id.to_string()).collect(),
        event,
    });
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "requires an isolated PostgreSQL database via TEST_DATABASE_URL"]
    async fn rate_limits_and_session_ownership() {
        let db = PgPool::connect(&std::env::var("TEST_DATABASE_URL").expect("TEST_DATABASE_URL"))
            .await
            .unwrap();
        sqlx::migrate!().run(&db).await.unwrap();
        let bucket = Uuid::new_v4().to_string();
        limit(&db, "test", &bucket, 2, 60).await.unwrap();
        limit(&db, "test", &bucket, 2, 60).await.unwrap();
        assert!(matches!(
            limit(&db, "test", &bucket, 2, 60).await,
            Err(ApiError(StatusCode::TOO_MANY_REQUESTS, _))
        ));
        let user = Uuid::new_v4();
        let name = format!("security_{}", &user.simple().to_string()[..12]);
        sqlx::query(
            "INSERT INTO users(id,username,email,password_hash) VALUES($1,$2,$3,'test-hash')",
        )
        .bind(user)
        .bind(&name)
        .bind(format!("{name}@example.test"))
        .execute(&db)
        .await
        .unwrap();
        let (current, _) = crate::insert_session(&db, user).await.unwrap();
        let (other, _) = crate::insert_session(&db, user).await.unwrap();
        let (events, _) = tokio::sync::broadcast::channel(8);
        let state = AppState::new(db.clone(), events);
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {current}").parse().unwrap(),
        );
        let sessions = list_sessions(State(state.clone()), headers.clone())
            .await
            .unwrap()
            .0;
        assert_eq!(sessions.as_array().unwrap().len(), 2);
        let other_id: Uuid = sqlx::query_scalar("SELECT id FROM sessions WHERE token_hash=$1")
            .bind(token_hash(&other))
            .fetch_one(&db)
            .await
            .unwrap();
        assert_eq!(
            revoke_session(State(state.clone()), headers.clone(), Path(other_id))
                .await
                .unwrap(),
            StatusCode::NO_CONTENT
        );
        assert!(authenticated(
            &db,
            &HeaderMap::from_iter([(
                header::AUTHORIZATION,
                format!("Bearer {other}").parse().unwrap()
            )])
        )
        .await
        .is_err());
        assert_eq!(
            set_privacy(
                State(state.clone()),
                headers.clone(),
                Json(PrivacyInput {
                    share_presence: false
                })
            )
            .await
            .unwrap(),
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            get_privacy(State(state), headers).await.unwrap().0["share_presence"],
            false
        );
        sqlx::query("DELETE FROM users WHERE id=$1")
            .bind(user)
            .execute(&db)
            .await
            .unwrap();
    }
}
