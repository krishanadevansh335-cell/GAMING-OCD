use crate::{authenticated, ApiError, ApiResult, AppState};
use axum::{
    extract::{Path, Query, State},
    http::{header, HeaderMap, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use gcc_communication::ServerEvent;
use rand::{rngs::OsRng, RngCore};
use reqwest::Url;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::Row;
use std::{collections::HashMap, time::Duration};
use uuid::Uuid;

const OP: &str = "https://steamcommunity.com/openid/login";
const NS: &str = "http://specs.openid.net/auth/2.0";
const IDENTIFIER: &str = "http://specs.openid.net/auth/2.0/identifier_select";

fn secret() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
fn hash(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))
}
fn db_error(_: sqlx::Error) -> ApiError {
    ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "Could not update social links.",
    )
}
fn base() -> ApiResult<Url> {
    let raw =
        std::env::var("GCC_PUBLIC_BASE_URL").unwrap_or_else(|_| "http://127.0.0.1:47832".into());
    let url = Url::parse(&raw).map_err(|_| {
        ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "Public URL is not configured.",
        )
    })?;
    let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    if !(url.scheme() == "https" || (local && url.scheme() == "http"))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "Public URL must be an HTTPS origin or local HTTP origin.",
        ));
    }
    Ok(url)
}
fn client() -> ApiResult<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| {
            ApiError(
                StatusCode::SERVICE_UNAVAILABLE,
                "Steam connection unavailable.",
            )
        })
}
fn steam_id(claim: &str) -> Option<&str> {
    let id = claim.strip_prefix("http://steamcommunity.com/openid/id/")?;
    (id.len() == 17 && id.bytes().all(|c| c.is_ascii_digit()) && id.starts_with("7656119"))
        .then_some(id)
}
pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/steam/link/start", post(start))
        .route("/v1/steam/link/callback", get(callback))
        .route("/v1/steam/link/confirm", post(confirm))
        .route("/v1/steam/link", get(link_status).delete(unlink))
        .route("/v1/steam/friends", get(friends))
        .route("/v1/friend-links", post(create_link).get(list_links))
        .route("/v1/friend-links/accept", post(accept_link))
        .route("/v1/friend-links/{id}", axum::routing::delete(revoke_link))
        .route("/join", get(join_page))
}
async fn start(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &h).await?;
    crate::security::limit(&s.db, "steam_link_start", &user.to_string(), 10, 900).await?;
    let origin = base()?;
    let state = secret();
    let mut callback = origin.join("v1/steam/link/callback").unwrap();
    callback.query_pairs_mut().append_pair("state", &state);
    sqlx::query("INSERT INTO steam_link_attempts(state_hash,user_id,expires_at) VALUES($1,$2,now()+interval '10 minutes')")
        .bind(hash(&state)).bind(user).execute(&s.db).await.map_err(db_error)?;
    let mut login = Url::parse(OP).unwrap();
    login.query_pairs_mut().extend_pairs([
        ("openid.ns", NS),
        ("openid.mode", "checkid_setup"),
        ("openid.return_to", callback.as_str()),
        ("openid.realm", origin.as_str()),
        ("openid.identity", IDENTIFIER),
        ("openid.claimed_id", IDENTIFIER),
    ]);
    Ok(Json(json!({"url":login.as_str()})))
}
fn valid_assertion(q: &HashMap<String, String>, expected: &str) -> Option<String> {
    let field = |key: &str| q.get(key).map(String::as_str).unwrap_or("");
    let signed: Vec<_> = field("openid.signed").split(',').collect();
    if field("openid.ns") != NS
        || field("openid.mode") != "id_res"
        || field("openid.op_endpoint") != OP
        || field("openid.return_to") != expected
        || field("openid.identity") != field("openid.claimed_id")
        || field("openid.sig").is_empty()
        || ![
            "op_endpoint",
            "return_to",
            "response_nonce",
            "claimed_id",
            "identity",
        ]
        .iter()
        .all(|f| signed.contains(f))
    {
        return None;
    }
    steam_id(field("openid.claimed_id")).map(str::to_owned)
}
async fn callback(
    State(s): State<AppState>,
    Query(q): Query<HashMap<String, String>>,
) -> ApiResult<Response> {
    let state = q
        .get("state")
        .filter(|v| v.len() == 64 && v.bytes().all(|b| b.is_ascii_hexdigit()))
        .ok_or(ApiError(
            StatusCode::BAD_REQUEST,
            "Invalid Steam link request.",
        ))?;
    let mut expected = base()?.join("v1/steam/link/callback").unwrap();
    expected.query_pairs_mut().append_pair("state", state);
    let id = valid_assertion(&q, expected.as_str()).ok_or(ApiError(
        StatusCode::BAD_REQUEST,
        "Invalid Steam assertion.",
    ))?;
    let nonce = q
        .get("openid.response_nonce")
        .filter(|n| n.len() <= 255)
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "Invalid Steam nonce."))?
        .clone();
    let timestamp = nonce
        .get(..20)
        .and_then(|t| chrono::DateTime::parse_from_rfc3339(t).ok())
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "Invalid Steam nonce."))?
        .timestamp();
    let now = chrono::Utc::now().timestamp();
    if timestamp < now - 300 || timestamp > now + 60 {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Steam assertion expired.",
        ));
    }
    let state_hash = hash(state);
    if sqlx::query("SELECT 1 FROM steam_link_attempts WHERE state_hash=$1 AND expires_at>now() AND steam_id IS NULL")
        .bind(&state_hash).fetch_optional(&s.db).await.map_err(db_error)?.is_none()
    { return Err(ApiError(StatusCode::BAD_REQUEST, "Steam link request expired or already used.")); }
    let mut params: Vec<(String, String)> = q
        .into_iter()
        .filter(|(k, _)| k.starts_with("openid.") && k != "openid.mode")
        .collect();
    params.push(("openid.mode".into(), "check_authentication".into()));
    let response = client()?
        .post(OP)
        .form(&params)
        .send()
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "Steam verification unavailable."))?;
    let verified = response.status().is_success()
        && response
            .text()
            .await
            .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "Steam verification unavailable."))?
            .lines()
            .any(|line| line.trim() == "is_valid:true");
    if !verified {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Steam verification failed.",
        ));
    }
    let code = secret();
    let mut tx = s.db.begin().await.map_err(db_error)?;
    let inserted = sqlx::query("INSERT INTO steam_openid_nonces(nonce_hash,expires_at) VALUES($1,now()+interval '10 minutes') ON CONFLICT DO NOTHING")
        .bind(hash(&nonce)).execute(&mut *tx).await.map_err(db_error)?.rows_affected();
    if inserted != 1 {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Steam assertion already used.",
        ));
    }
    let changed = sqlx::query("UPDATE steam_link_attempts SET steam_id=$2,confirmation_hash=$3 WHERE state_hash=$1 AND expires_at>now() AND steam_id IS NULL")
        .bind(state_hash).bind(id).bind(hash(&code)).execute(&mut *tx).await.map_err(db_error)?.rows_affected();
    if changed != 1 {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "Steam link request expired or already used.",
        ));
    }
    tx.commit().await.map_err(db_error)?;
    Ok(private_html(format!("<h1>Steam verified</h1><p>Return to GCC and enter this confirmation code to link Steam.</p><p><code>{code}</code></p>")))
}
fn private_html(body: String) -> Response {
    ([(header::CACHE_CONTROL, "no-store"), (header::REFERRER_POLICY, "no-referrer")],
      Html(format!("<!doctype html><html><head><meta charset=utf-8><title>GCC</title></head><body>{body}</body></html>"))).into_response()
}
#[derive(Deserialize)]
struct Code {
    code: String,
}
async fn confirm(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<Code>,
) -> ApiResult<StatusCode> {
    let user = authenticated(&s.db, &h).await?;
    crate::security::limit(&s.db, "steam_link_confirm", &user.to_string(), 10, 900).await?;
    let mut tx = s.db.begin().await.map_err(db_error)?;
    let id: Option<String> = sqlx::query_scalar("DELETE FROM steam_link_attempts WHERE user_id=$1 AND confirmation_hash=$2 AND expires_at>now() RETURNING steam_id")
        .bind(user).bind(hash(&input.code.trim().to_lowercase())).fetch_optional(&mut *tx).await.map_err(db_error)?.flatten();
    let id = id.ok_or(ApiError(
        StatusCode::BAD_REQUEST,
        "Invalid or expired confirmation code.",
    ))?;
    let result = sqlx::query(
        "INSERT INTO steam_links(user_id,steam_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    )
    .bind(user)
    .bind(id)
    .execute(&mut *tx)
    .await
    .map_err(db_error)?;
    if result.rows_affected() != 1 {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "This GCC or Steam account is already linked.",
        ));
    }
    tx.commit().await.map_err(db_error)?;
    Ok(StatusCode::NO_CONTENT)
}
async fn link_status(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &h).await?;
    let id: Option<String> =
        sqlx::query_scalar("SELECT steam_id FROM steam_links WHERE user_id=$1")
            .bind(user)
            .fetch_optional(&s.db)
            .await
            .map_err(db_error)?;
    Ok(Json(json!({"steam_id":id})))
}
async fn unlink(State(s): State<AppState>, h: HeaderMap) -> ApiResult<StatusCode> {
    let user = authenticated(&s.db, &h).await?;
    let mut tx = s.db.begin().await.map_err(db_error)?;
    sqlx::query("DELETE FROM steam_links WHERE user_id=$1")
        .bind(user)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
    sqlx::query("DELETE FROM steam_link_attempts WHERE user_id=$1")
        .bind(user)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
    tx.commit().await.map_err(db_error)?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct SteamFriends {
    friendslist: Option<SteamFriendList>,
}
#[derive(Deserialize)]
struct SteamFriendList {
    #[serde(default)]
    friends: Vec<SteamFriend>,
}
#[derive(Deserialize)]
struct SteamFriend {
    steamid: String,
}

async fn friends(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &h).await?;
    let id: String = sqlx::query_scalar("SELECT steam_id FROM steam_links WHERE user_id=$1")
        .bind(user)
        .fetch_optional(&s.db)
        .await
        .map_err(db_error)?
        .ok_or(ApiError(StatusCode::CONFLICT, "Link Steam first."))?;
    let key = std::env::var("STEAM_WEB_API_KEY")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .ok_or(ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "Steam friend discovery is not configured on the server.",
        ))?;
    let response = client()?
        .get("https://api.steampowered.com/ISteamUser/GetFriendList/v1/")
        .query(&[
            ("key", key.as_str()),
            ("steamid", id.as_str()),
            ("relationship", "friend"),
        ])
        .send()
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "Steam friend service unavailable."))?;
    if response.status() == StatusCode::UNAUTHORIZED || response.status() == StatusCode::FORBIDDEN {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "Steam denied access. Check friend-list privacy and server API configuration.",
        ));
    }
    if !response.status().is_success() {
        return Err(ApiError(
            StatusCode::BAD_GATEWAY,
            "Steam friend service unavailable.",
        ));
    }
    let data: SteamFriends = response
        .json()
        .await
        .map_err(|_| ApiError(StatusCode::BAD_GATEWAY, "Invalid Steam friend response."))?;
    let ids: Vec<String> = data
        .friendslist
        .ok_or(ApiError(
            StatusCode::BAD_GATEWAY,
            "Steam friend list unavailable.",
        ))?
        .friends
        .into_iter()
        .map(|f| f.steamid)
        .filter(|id| id.len() == 17 && id.bytes().all(|b| b.is_ascii_digit()))
        .collect();
    let rows = sqlx::query("SELECT u.id,u.username,p.display_name FROM steam_links l JOIN users u ON u.id=l.user_id JOIN profiles p ON p.user_id=u.id WHERE l.steam_id=ANY($1) AND u.id<>$2 AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=u.id) OR (b.blocker_id=u.id AND b.blocked_id=$2))")
        .bind(&ids).bind(user).fetch_all(&s.db).await.map_err(db_error)?;
    Ok(Json(Value::Array(rows.iter().map(|r| json!({"id":r.get::<Uuid,_>("id"),"username":r.get::<String,_>("username"),"display_name":r.get::<String,_>("display_name")})).collect())))
}

async fn create_link(
    State(s): State<AppState>,
    h: HeaderMap,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let user = authenticated(&s.db, &h).await?;
    crate::security::limit(&s.db, "invite_link_create", &user.to_string(), 20, 600).await?;
    let origin = base()?;
    let token = secret();
    let id = Uuid::new_v4();
    let mut tx = s.db.begin().await.map_err(db_error)?;
    let party: Uuid = sqlx::query_scalar("INSERT INTO gaming_parties(id,owner_id) VALUES($1,$2) ON CONFLICT(owner_id) DO UPDATE SET owner_id=EXCLUDED.owner_id RETURNING id")
        .bind(Uuid::new_v4()).bind(user).fetch_one(&mut *tx).await.map_err(db_error)?;
    sqlx::query(
        "INSERT INTO gaming_party_members(party_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    )
    .bind(party)
    .bind(user)
    .execute(&mut *tx)
    .await
    .map_err(db_error)?;
    sqlx::query("INSERT INTO friend_invite_links(id,token_hash,owner_id,party_id,expires_at) VALUES($1,$2,$3,$4,now()+interval '24 hours')")
        .bind(id).bind(hash(&token)).bind(user).bind(party).execute(&mut *tx).await.map_err(db_error)?;
    tx.commit().await.map_err(db_error)?;
    let mut url = origin.join("join").unwrap();
    url.set_fragment(Some(&token));
    Ok((
        StatusCode::CREATED,
        Json(json!({"id":id,"url":url.as_str(),"expires_in_seconds":86400})),
    ))
}
async fn list_links(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &h).await?;
    let rows = sqlx::query("SELECT id,expires_at::text AS expires_at, CASE WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN used_at IS NOT NULL THEN 'used' WHEN expires_at<=now() THEN 'expired' ELSE 'active' END AS state FROM friend_invite_links WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 100")
        .bind(user).fetch_all(&s.db).await.map_err(db_error)?;
    Ok(Json(Value::Array(rows.iter().map(|r| json!({"id":r.get::<Uuid,_>("id"),"expires_at":r.get::<String,_>("expires_at"),"state":r.get::<String,_>("state")})).collect())))
}
async fn revoke_link(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    let user = authenticated(&s.db, &h).await?;
    let result = sqlx::query("UPDATE friend_invite_links SET revoked_at=now() WHERE id=$1 AND owner_id=$2 AND revoked_at IS NULL AND used_at IS NULL")
        .bind(id).bind(user).execute(&s.db).await.map_err(db_error)?;
    if result.rows_affected() != 1 {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "Active invite link not found.",
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}
async fn accept_link(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<Code>,
) -> ApiResult<StatusCode> {
    let user = authenticated(&s.db, &h).await?;
    crate::security::limit(&s.db, "invite_link_accept", &user.to_string(), 30, 600).await?;
    let token = input.code.trim();
    if token.len() != 64 || !token.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Invalid invitation code.",
        ));
    }
    let mut tx = s.db.begin().await.map_err(db_error)?;
    let row = sqlx::query("SELECT id,owner_id,party_id FROM friend_invite_links WHERE token_hash=$1 AND revoked_at IS NULL AND used_at IS NULL AND expires_at>now() FOR UPDATE")
        .bind(hash(&token.to_ascii_lowercase())).fetch_optional(&mut *tx).await.map_err(db_error)?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "Invitation is expired, revoked or already used."))?;
    let owner: Uuid = row.get("owner_id");
    let id: Uuid = row.get("id");
    let party: Uuid = row.get("party_id");
    if user == owner {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "You cannot accept your own invitation.",
        ));
    }
    if sqlx::query("SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)")
        .bind(user).bind(owner).fetch_optional(&mut *tx).await.map_err(db_error)?.is_some()
    { return Err(ApiError(StatusCode::FORBIDDEN, "Invitation unavailable.")); }
    let existing = sqlx::query("SELECT id FROM friendships WHERE (requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1) FOR UPDATE")
        .bind(user).bind(owner).fetch_optional(&mut *tx).await.map_err(db_error)?;
    if let Some(existing) = existing {
        sqlx::query("UPDATE friendships SET state='accepted',updated_at=now() WHERE id=$1")
            .bind(existing.get::<Uuid, _>("id"))
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
    } else {
        sqlx::query("INSERT INTO friendships(id,requester_id,addressee_id,state) VALUES($1,$2,$3,'accepted')")
            .bind(Uuid::new_v4()).bind(owner).bind(user).execute(&mut *tx).await.map_err(db_error)?;
    }
    sqlx::query(
        "INSERT INTO gaming_party_members(party_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    )
    .bind(party)
    .bind(user)
    .execute(&mut *tx)
    .await
    .map_err(db_error)?;
    sqlx::query("UPDATE friend_invite_links SET used_by=$2,used_at=now() WHERE id=$1")
        .bind(id)
        .bind(user)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
    let event = json!({"type":"friend_link_accepted","user_id":user,"party_id":party});
    sqlx::query("INSERT INTO notifications(id,user_id,kind,payload) VALUES($1,$2,'friend_link_accepted',$3)")
        .bind(Uuid::new_v4()).bind(owner).bind(&event).execute(&mut *tx).await.map_err(db_error)?;
    tx.commit().await.map_err(db_error)?;
    let _ = s.presence.send(ServerEvent::Social {
        recipients: vec![owner.to_string()],
        event,
    });
    Ok(StatusCode::NO_CONTENT)
}
async fn join_page() -> Response {
    private_html("<h1>GCC party invitation</h1><p>Copy the invitation code below. Open GCC, sign in or create an account, then paste the code into Communication Center to join the party and add the sender as a friend.</p><code id=\"code\"></code><script>const c=location.hash.slice(1);document.getElementById('code').textContent=/^[a-f0-9]{64}$/.test(c)?c:'Invalid invitation link';</script>".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tower::ServiceExt;

    #[tokio::test]
    #[ignore = "requires an isolated PostgreSQL database via TEST_DATABASE_URL"]
    async fn steam_confirmation_is_scoped_to_the_requesting_account() {
        let db =
            sqlx::PgPool::connect(&std::env::var("TEST_DATABASE_URL").expect("TEST_DATABASE_URL"))
                .await
                .unwrap();
        sqlx::migrate!().run(&db).await.unwrap();
        async fn account(db: &sqlx::PgPool) -> (Uuid, HeaderMap) {
            let id = Uuid::new_v4();
            let name = format!("steam_{}", &id.simple().to_string()[..12]);
            sqlx::query(
                "INSERT INTO users(id,username,email,password_hash) VALUES($1,$2,$3,'test-hash')",
            )
            .bind(id)
            .bind(&name)
            .bind(format!("{name}@example.test"))
            .execute(db)
            .await
            .unwrap();
            let token = crate::insert_session(db, id).await.unwrap().0;
            let mut headers = HeaderMap::new();
            headers.insert(
                header::AUTHORIZATION,
                format!("Bearer {token}").parse().unwrap(),
            );
            (id, headers)
        }
        let (owner, owner_headers) = account(&db).await;
        let (other, other_headers) = account(&db).await;
        let code = secret();
        // Seed a verified callback result. Live Steam verification is a separate manual test.
        sqlx::query("INSERT INTO steam_link_attempts(state_hash,user_id,steam_id,confirmation_hash,expires_at) VALUES($1,$2,'76561198000000000',$3,now()+interval '10 minutes')")
            .bind(hash(&secret())).bind(owner).bind(hash(&code)).execute(&db).await.unwrap();
        let (events, _) = tokio::sync::broadcast::channel(8);
        let state = AppState::new(db.clone(), events);
        let wrong = confirm(
            State(state.clone()),
            other_headers,
            Json(Code { code: code.clone() }),
        )
        .await;
        assert!(matches!(wrong, Err(ApiError(StatusCode::BAD_REQUEST, _))));
        assert_eq!(
            confirm(
                State(state.clone()),
                owner_headers.clone(),
                Json(Code { code: code.clone() })
            )
            .await
            .unwrap(),
            StatusCode::NO_CONTENT
        );
        let status = link_status(State(state.clone()), owner_headers.clone())
            .await
            .unwrap();
        assert_eq!(status.0["steam_id"], "76561198000000000");
        assert!(confirm(
            State(state.clone()),
            owner_headers.clone(),
            Json(Code { code })
        )
        .await
        .is_err());
        assert_eq!(
            unlink(State(state), owner_headers).await.unwrap(),
            StatusCode::NO_CONTENT
        );
        sqlx::query("DELETE FROM users WHERE id=$1 OR id=$2")
            .bind(owner)
            .bind(other)
            .execute(&db)
            .await
            .unwrap();
    }

    #[tokio::test]
    #[ignore = "requires an isolated PostgreSQL database via TEST_DATABASE_URL"]
    async fn party_links_are_single_use_and_revocable() {
        let db =
            sqlx::PgPool::connect(&std::env::var("TEST_DATABASE_URL").expect("TEST_DATABASE_URL"))
                .await
                .unwrap();
        sqlx::migrate!().run(&db).await.unwrap();
        async fn account(db: &sqlx::PgPool) -> (Uuid, String) {
            let id = Uuid::new_v4();
            let name = format!("link_{}", &id.simple().to_string()[..12]);
            sqlx::query(
                "INSERT INTO users(id,username,email,password_hash) VALUES($1,$2,$3,'test-hash')",
            )
            .bind(id)
            .bind(&name)
            .bind(format!("{name}@example.test"))
            .execute(db)
            .await
            .unwrap();
            (id, crate::insert_session(db, id).await.unwrap().0)
        }
        let (owner, owner_token) = account(&db).await;
        let (recipient, recipient_token) = account(&db).await;
        let (events, _) = tokio::sync::broadcast::channel(16);
        let app = crate::build_router(AppState::new(db.clone(), events));
        async fn request(
            app: &Router,
            token: &str,
            method: &str,
            path: &str,
            body: Value,
        ) -> (StatusCode, Value) {
            let response = app
                .clone()
                .oneshot(
                    axum::http::Request::builder()
                        .method(method)
                        .uri(path)
                        .header("authorization", format!("Bearer {token}"))
                        .header("content-type", "application/json")
                        .body(axum::body::Body::from(body.to_string()))
                        .unwrap(),
                )
                .await
                .unwrap();
            let status = response.status();
            let bytes = axum::body::to_bytes(response.into_body(), 1_000_000)
                .await
                .unwrap();
            (
                status,
                serde_json::from_slice(&bytes).unwrap_or(Value::Null),
            )
        }
        let (status, link) =
            request(&app, &owner_token, "POST", "/v1/friend-links", Value::Null).await;
        assert_eq!(status, StatusCode::CREATED);
        let code = Url::parse(link["url"].as_str().unwrap())
            .unwrap()
            .fragment()
            .unwrap()
            .to_owned();
        let body = json!({"code":code});
        assert_eq!(
            request(
                &app,
                &recipient_token,
                "POST",
                "/v1/friend-links/accept",
                body.clone()
            )
            .await
            .0,
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            request(
                &app,
                &recipient_token,
                "POST",
                "/v1/friend-links/accept",
                body
            )
            .await
            .0,
            StatusCode::NOT_FOUND
        );
        let count: i64 = sqlx::query_scalar("SELECT count(*) FROM gaming_party_members m JOIN gaming_parties p ON p.id=m.party_id WHERE p.owner_id=$1 AND m.user_id=$2")
            .bind(owner).bind(recipient).fetch_one(&db).await.unwrap();
        assert_eq!(count, 1);
        let (_, link) = request(&app, &owner_token, "POST", "/v1/friend-links", Value::Null).await;
        let code = Url::parse(link["url"].as_str().unwrap())
            .unwrap()
            .fragment()
            .unwrap()
            .to_owned();
        let path = format!("/v1/friend-links/{}", link["id"].as_str().unwrap());
        assert_eq!(
            request(&app, &recipient_token, "DELETE", &path, Value::Null)
                .await
                .0,
            StatusCode::NOT_FOUND
        );
        assert_eq!(
            request(&app, &owner_token, "DELETE", &path, Value::Null)
                .await
                .0,
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            request(
                &app,
                &recipient_token,
                "POST",
                "/v1/friend-links/accept",
                json!({"code":code})
            )
            .await
            .0,
            StatusCode::NOT_FOUND
        );
        sqlx::query("DELETE FROM users WHERE id=$1 OR id=$2")
            .bind(owner)
            .bind(recipient)
            .execute(&db)
            .await
            .unwrap();
    }
    #[test]
    fn steam_claims_are_strict() {
        assert_eq!(
            steam_id("http://steamcommunity.com/openid/id/76561198000000000"),
            Some("76561198000000000")
        );
        for claim in [
            "https://evil.test/openid/id/76561198000000000",
            "http://steamcommunity.com/openid/id/76561198000000000?x",
            "http://steamcommunity.com/openid/id/123",
        ] {
            assert!(steam_id(claim).is_none());
        }
        assert_ne!(hash(&secret()), hash(&secret()));
    }
    #[test]
    fn rejects_unsigned_or_mismatched_assertions() {
        let mut q: HashMap<String, String> = [
            ("openid.ns", NS),
            ("openid.mode", "id_res"),
            ("openid.op_endpoint", OP),
            ("openid.return_to", "http://localhost/callback"),
            (
                "openid.identity",
                "http://steamcommunity.com/openid/id/76561198000000000",
            ),
            (
                "openid.claimed_id",
                "http://steamcommunity.com/openid/id/76561198000000000",
            ),
            ("openid.sig", "signature"),
            (
                "openid.signed",
                "op_endpoint,return_to,response_nonce,claimed_id,identity",
            ),
        ]
        .into_iter()
        .map(|(k, v)| (k.into(), v.into()))
        .collect();
        assert!(valid_assertion(&q, "http://localhost/callback").is_some());
        assert!(valid_assertion(&q, "http://other/callback").is_none());
        q.insert("openid.signed".into(), "identity".into());
        assert!(valid_assertion(&q, "http://localhost/callback").is_none());
    }
}
