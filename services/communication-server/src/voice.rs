//! Authenticated, microphone-only LiveKit grants for GCC gaming parties.
use crate::{authenticated, ApiError, ApiResult, AppState};
use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use hmac::{Hmac, Mac};
use serde_json::{json, Value};
use sqlx::Row;
use uuid::Uuid;

const TOKEN_LIFETIME_SECONDS: i64 = 300;

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/parties", get(list_parties))
        .route("/v1/parties/{id}/voice-token", post(voice_token))
}

fn unavailable() -> ApiError {
    ApiError(
        StatusCode::SERVICE_UNAVAILABLE,
        "Party voice is not configured.",
    )
}

fn config() -> ApiResult<(String, String, String)> {
    let key = std::env::var("LIVEKIT_API_KEY").map_err(|_| unavailable())?;
    let secret = std::env::var("LIVEKIT_API_SECRET").map_err(|_| unavailable())?;
    let url = std::env::var("LIVEKIT_URL").map_err(|_| unavailable())?;
    let parsed = reqwest::Url::parse(&url).map_err(|_| unavailable())?;
    let local = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if key.trim().is_empty()
        || secret.len() < 32
        || parsed.host_str().is_none()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
        || !(parsed.scheme() == "wss" || (local && parsed.scheme() == "ws"))
    {
        return Err(unavailable());
    }
    Ok((key, secret, url))
}

fn token(key: &str, secret: &str, party: Uuid, user: Uuid, name: &str, now: i64) -> String {
    let header = URL_SAFE_NO_PAD.encode(br#"{"alg":"HS256","typ":"JWT"}"#);
    let claims = json!({
        "iss": key,
        "sub": user.to_string(),
        "name": name,
        "iat": now,
        "nbf": now - 5,
        "exp": now + TOKEN_LIFETIME_SECONDS,
        "video": {
            "room": format!("gcc-party-{party}"),
            "roomJoin": true,
            "canPublish": true,
            "canPublishSources": ["microphone"],
            "canSubscribe": true,
            "canPublishData": false
        }
    });
    let payload = URL_SAFE_NO_PAD.encode(claims.to_string());
    let message = format!("{header}.{payload}");
    let mut mac = Hmac::<sha2::Sha256>::new_from_slice(secret.as_bytes())
        .expect("HMAC accepts any key length");
    mac.update(message.as_bytes());
    format!(
        "{message}.{}",
        URL_SAFE_NO_PAD.encode(mac.finalize().into_bytes())
    )
}

async fn list_parties(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &h).await?;
    let rows = sqlx::query("SELECT p.id,p.owner_id,u.username FROM gaming_party_members m JOIN gaming_parties p ON p.id=m.party_id JOIN users u ON u.id=p.owner_id WHERE m.user_id=$1 ORDER BY p.created_at DESC")
        .bind(user).fetch_all(&s.db).await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not list parties."))?;
    Ok(Json(Value::Array(
        rows.iter()
            .map(|r| {
                json!({
                    "id": r.get::<Uuid,_>("id"), "owner_id": r.get::<Uuid,_>("owner_id"),
                    "owner_username": r.get::<String,_>("username")
                })
            })
            .collect(),
    )))
}

async fn voice_token(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(party): Path<Uuid>,
) -> ApiResult<Response> {
    let user = authenticated(&s.db, &h).await?;
    let member = sqlx::query("SELECT p.display_name FROM gaming_party_members m JOIN profiles p ON p.user_id=m.user_id WHERE m.party_id=$1 AND m.user_id=$2")
        .bind(party).bind(user).fetch_optional(&s.db).await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not verify party membership."))?
        .ok_or(ApiError(StatusCode::FORBIDDEN, "You are not a member of this party."))?;
    let (key, secret, url) = config()?;
    let name: String = member.get("display_name");
    let jwt = token(
        &key,
        &secret,
        party,
        user,
        &name,
        chrono::Utc::now().timestamp(),
    );
    Ok((
        [
            (header::CACHE_CONTROL, "no-store"),
            (header::PRAGMA, "no-cache"),
        ],
        Json(json!({"server_url":url,"token":jwt,"expires_in_seconds":TOKEN_LIFETIME_SECONDS})),
    )
        .into_response())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "requires an isolated PostgreSQL database via TEST_DATABASE_URL"]
    async fn voice_tokens_require_current_party_membership() {
        use tower::ServiceExt;
        let db =
            sqlx::PgPool::connect(&std::env::var("TEST_DATABASE_URL").expect("TEST_DATABASE_URL"))
                .await
                .unwrap();
        sqlx::migrate!().run(&db).await.unwrap();
        async fn user(db: &sqlx::PgPool) -> (Uuid, String) {
            let id = Uuid::new_v4();
            let name = format!("voice_{}", &id.simple().to_string()[..12]);
            sqlx::query(
                "INSERT INTO users(id,username,email,password_hash) VALUES($1,$2,$3,'test-hash')",
            )
            .bind(id)
            .bind(&name)
            .bind(format!("{name}@example.test"))
            .execute(db)
            .await
            .unwrap();
            sqlx::query("INSERT INTO profiles(user_id,display_name) VALUES($1,$2)")
                .bind(id)
                .bind(name)
                .execute(db)
                .await
                .unwrap();
            (id, crate::insert_session(db, id).await.unwrap().0)
        }
        let (owner, owner_token) = user(&db).await;
        let (outsider, outsider_token) = user(&db).await;
        let party = Uuid::new_v4();
        sqlx::query("INSERT INTO gaming_parties(id,owner_id) VALUES($1,$2)")
            .bind(party)
            .bind(owner)
            .execute(&db)
            .await
            .unwrap();
        sqlx::query("INSERT INTO gaming_party_members(party_id,user_id) VALUES($1,$2)")
            .bind(party)
            .bind(owner)
            .execute(&db)
            .await
            .unwrap();
        let (presence, _) = tokio::sync::broadcast::channel(16);
        let app = crate::build_router(crate::AppState::new(db.clone(), presence));
        async fn request(app: axum::Router, party: Uuid, token: &str) -> StatusCode {
            app.oneshot(
                axum::http::Request::builder()
                    .method("POST")
                    .uri(format!("/v1/parties/{party}/voice-token"))
                    .header("authorization", format!("Bearer {token}"))
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap()
            .status()
        }
        assert_eq!(
            request(app.clone(), party, &outsider_token).await,
            StatusCode::FORBIDDEN
        );
        let member_status = request(app.clone(), party, &owner_token).await;
        assert_eq!(
            member_status,
            if config().is_ok() {
                StatusCode::OK
            } else {
                StatusCode::SERVICE_UNAVAILABLE
            }
        );
        sqlx::query("DELETE FROM gaming_party_members WHERE party_id=$1 AND user_id=$2")
            .bind(party)
            .bind(owner)
            .execute(&db)
            .await
            .unwrap();
        assert_eq!(
            request(app, party, &owner_token).await,
            StatusCode::FORBIDDEN
        );
        sqlx::query("DELETE FROM users WHERE id IN ($1,$2)")
            .bind(owner)
            .bind(outsider)
            .execute(&db)
            .await
            .unwrap();
    }

    #[test]
    fn tokens_are_signed_and_scoped_to_one_microphone_room() {
        let party = Uuid::new_v4();
        let user = Uuid::new_v4();
        let jwt = token(
            "key",
            "a-secret-for-testing-only-123456789",
            party,
            user,
            "Player",
            1000,
        );
        let parts: Vec<_> = jwt.split('.').collect();
        assert_eq!(parts.len(), 3);
        let claims: Value =
            serde_json::from_slice(&URL_SAFE_NO_PAD.decode(parts[1]).unwrap()).unwrap();
        assert_eq!(claims["sub"], user.to_string());
        assert_eq!(claims["video"]["room"], format!("gcc-party-{party}"));
        assert_eq!(claims["video"]["canPublishSources"], json!(["microphone"]));
        assert_eq!(claims["video"]["canPublishData"], false);
        assert_eq!(claims["exp"], 1300);
        let mut mac =
            Hmac::<sha2::Sha256>::new_from_slice(b"a-secret-for-testing-only-123456789").unwrap();
        mac.update(format!("{}.{}", parts[0], parts[1]).as_bytes());
        mac.verify_slice(&URL_SAFE_NO_PAD.decode(parts[2]).unwrap())
            .unwrap();
    }
}
