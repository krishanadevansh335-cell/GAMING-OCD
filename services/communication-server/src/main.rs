use argon2::{
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
    Argon2,
};
use axum::extract::DefaultBodyLimit;
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        State,
    },
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use chrono::{DateTime, Duration, Utc};
use gcc_communication::{
    AuthResponse, ClientEvent, Credentials, Profile, ProfileUpdate, Registration, ServerEvent,
};
use rand::rngs::OsRng;
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Row};
use std::{
    collections::HashMap,
    env,
    net::SocketAddr,
    sync::{Arc, Mutex},
};
use tokio::sync::broadcast;
use tower_http::{set_header::SetResponseHeaderLayer, trace::TraceLayer};
use uuid::Uuid;

mod game_activity;
mod party_invitations;
mod security;
mod social;
mod soundboard;
mod squad_voice;
mod steam_social;
mod voice;

#[derive(Clone)]
pub(crate) struct AppState {
    pub(crate) db: PgPool,
    pub(crate) presence: broadcast::Sender<ServerEvent>,
    connections: Arc<Mutex<HashMap<Uuid, usize>>>,
    activities: Arc<Mutex<HashMap<Uuid, game_activity::Activity>>>,
}
impl AppState {
    fn new(db: PgPool, presence: broadcast::Sender<ServerEvent>) -> Self {
        Self {
            db,
            presence,
            connections: Arc::default(),
            activities: Arc::default(),
        }
    }

    fn connection_opened(&self, user_id: Uuid) -> bool {
        let Ok(mut connections) = self.connections.lock() else {
            return false;
        };
        let count = connections.entry(user_id).or_default();
        *count = count.saturating_add(1);
        *count == 1
    }

    fn connection_closed(&self, user_id: Uuid) -> bool {
        let Ok(mut connections) = self.connections.lock() else {
            return false;
        };
        let Some(count) = connections.get_mut(&user_id) else {
            return false;
        };
        if *count > 1 {
            *count -= 1;
            return false;
        }
        connections.remove(&user_id);
        true
    }

    fn online_users(&self) -> Vec<Uuid> {
        self.connections
            .lock()
            .map(|connections| connections.keys().copied().collect())
            .unwrap_or_default()
    }
}
#[derive(Debug)]
pub(crate) struct ApiError(pub(crate) StatusCode, pub(crate) &'static str);
impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(serde_json::json!({"error":self.1}))).into_response()
    }
}
pub(crate) type ApiResult<T> = Result<T, ApiError>;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let _ = dotenvy::dotenv();
    tracing_subscriber::fmt()
        .with_env_filter(
            env::var("RUST_LOG")
                .unwrap_or_else(|_| "communication_server=info,tower_http=info".into()),
        )
        .init();
    let url = env::var("DATABASE_URL")?;
    let db = PgPool::connect(&url).await?;
    sqlx::migrate!().run(&db).await?;
    let (presence, _) = broadcast::channel(512);
    let cleanup_db = db.clone();
    tokio::spawn(async move {
        let mut timer = tokio::time::interval(std::time::Duration::from_secs(60));
        loop {
            timer.tick().await;
            if sqlx::query("DELETE FROM security_rate_limits WHERE resets_at<=now()")
                .execute(&cleanup_db)
                .await
                .is_err()
            {
                tracing::warn!("Could not clean expired security rate limits");
            }
            let _ = sqlx::query("DELETE FROM steam_openid_nonces WHERE expires_at<=now()")
                .execute(&cleanup_db)
                .await;
            let _ = sqlx::query("DELETE FROM steam_link_attempts WHERE expires_at<=now()")
                .execute(&cleanup_db)
                .await;
        }
    });
    let app = build_router(AppState::new(db, presence));
    let bind = env::var("GCC_COMMUNICATION_BIND").unwrap_or_else(|_| {
        env::var("PORT")
            .map(|port| format!("0.0.0.0:{port}"))
            .unwrap_or_else(|_| "127.0.0.1:47832".into())
    });
    let addr: SocketAddr = bind.parse()?;
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!(%addr, "communication server listening");
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}

fn build_router(state: AppState) -> Router {
    Router::new()
        .route(
            "/v1/health",
            get(|State(state): State<AppState>| async move {
                match sqlx::query("SELECT 1").execute(&state.db).await {
                    Ok(_) => (StatusCode::OK, Json(serde_json::json!({"status":"ok"}))),
                    Err(_) => (
                        StatusCode::SERVICE_UNAVAILABLE,
                        Json(serde_json::json!({"status":"unavailable"})),
                    ),
                }
            }),
        )
        .route("/v1/auth/register", post(register))
        .route("/v1/auth/login", post(login))
        .route("/v1/auth/google", post(google_login))
        .route("/v1/auth/logout", post(logout))
        .route("/v1/me", get(get_profile).patch(update_profile))
        .route("/v1/events", get(websocket))
        .merge(social::routes())
        .merge(game_activity::routes())
        .merge(party_invitations::routes())
        .merge(steam_social::routes())
        .merge(voice::routes())
        .merge(squad_voice::router())
        .merge(soundboard::router())
        .merge(security::routes())
        .layer(DefaultBodyLimit::max(16 * 1024))
        .layer(SetResponseHeaderLayer::if_not_present(
            axum::http::header::X_CONTENT_TYPE_OPTIONS,
            axum::http::HeaderValue::from_static("nosniff"),
        ))
        .layer(
            TraceLayer::new_for_http().make_span_with(|request: &axum::http::Request<_>| {
                let route = request
                    .extensions()
                    .get::<axum::extract::MatchedPath>()
                    .map(|p| p.as_str())
                    .unwrap_or("unmatched");
                tracing::info_span!("http_request", method = %request.method(), route = %route)
            }),
        )
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            security::rate_auth,
        ))
        .with_state(state)
}

fn validate_credentials(c: &Registration) -> ApiResult<()> {
    let u = c.username.trim();
    if !(3..=32).contains(&u.len())
        || !u
            .chars()
            .all(|x| x.is_ascii_alphanumeric() || x == '_' || x == '-')
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Username must be 3–32 letters, numbers, _ or -.",
        ));
    }
    if !(8..=128).contains(&c.password.chars().count()) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Password must be 8–128 characters.",
        ));
    }
    Ok(())
}
fn validate_email(email: &str) -> ApiResult<String> {
    let value = email.trim().to_ascii_lowercase();
    let valid = value.len() <= 254
        && value.matches('@').count() == 1
        && value.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty()
                && !domain.is_empty()
                && domain.contains('.')
                && !domain.starts_with('.')
                && !domain.ends_with('.')
                && !value.chars().any(char::is_whitespace)
        });
    if !valid {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Enter a valid email address.",
        ));
    }
    Ok(value)
}
fn token_hash(t: &str) -> Vec<u8> {
    Sha256::digest(t.as_bytes()).to_vec()
}
fn create_token() -> String {
    use rand::RngCore;
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
fn profile(row: &sqlx::postgres::PgRow) -> Profile {
    Profile {
        id: row.get::<Uuid, _>("id").to_string(),
        username: row.get("username"),
        display_name: row.get("display_name"),
        created_at: row.get::<DateTime<Utc>, _>("created_at").to_rfc3339(),
        needs_username: !row.get::<bool, _>("username_chosen"),
    }
}
async fn insert_session(db: &PgPool, user_id: Uuid) -> ApiResult<(String, DateTime<Utc>)> {
    let token = create_token();
    let expiry = Utc::now() + Duration::days(30);
    sqlx::query("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)")
        .bind(token_hash(&token))
        .bind(user_id)
        .bind(expiry)
        .execute(db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not create session.",
            )
        })?;
    Ok((token, expiry))
}
async fn auth_response(db: &PgPool, user_id: Uuid) -> ApiResult<Json<AuthResponse>> {
    let row=sqlx::query("SELECT u.id,u.username,u.username_chosen,u.created_at,p.display_name FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.id=$1").bind(user_id).fetch_one(db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not load profile."))?;
    let (token, expiry) = insert_session(db, user_id).await?;
    Ok(Json(AuthResponse {
        token,
        expires_at: expiry.to_rfc3339(),
        profile: profile(&row),
    }))
}
async fn register(
    State(s): State<AppState>,
    Json(c): Json<Registration>,
) -> ApiResult<(StatusCode, Json<AuthResponse>)> {
    validate_credentials(&c)?;
    let email = validate_email(&c.email)?;
    let username = c.username.trim().to_ascii_lowercase();
    let permit = security::password_permit()?;
    let password = c.password;
    let hash = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default()
            .hash_password(password.as_bytes(), &salt)
            .map(|hash| hash.to_string())
    })
    .await
    .map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not hash password.",
        )
    })?
    .map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not hash password.",
        )
    })?;
    let id = Uuid::new_v4();
    let mut tx =
        s.db.begin()
            .await
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable."))?;
    let result =
        sqlx::query("INSERT INTO users(id,username,email,password_hash) VALUES($1,$2,$3,$4)")
            .bind(id)
            .bind(&username)
            .bind(email)
            .bind(hash)
            .execute(&mut *tx)
            .await;
    if result.is_err() {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "Username or email is already in use.",
        ));
    }
    sqlx::query("INSERT INTO profiles(user_id,display_name) VALUES($1,$2)")
        .bind(id)
        .bind(&c.username.trim())
        .execute(&mut *tx)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not create profile.",
            )
        })?;
    tx.commit()
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not save account."))?;
    Ok((StatusCode::CREATED, auth_response(&s.db, id).await?))
}
async fn login(
    State(s): State<AppState>,
    Json(c): Json<Credentials>,
) -> ApiResult<Json<AuthResponse>> {
    if c.password.chars().count() > 128 || c.email_or_username.trim().len() > 254 {
        return Err(ApiError(
            StatusCode::UNAUTHORIZED,
            "Invalid username or password.",
        ));
    }
    let identity = c.email_or_username.trim().to_ascii_lowercase();
    security::limit(&s.db, "login_identity", &identity, 12, 900).await?;
    let row = sqlx::query("SELECT id,password_hash,disabled_at FROM users WHERE lower(username)=$1 OR lower(email)=$1")
        .bind(identity)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable."))?;
    let stored_hash: String = row.as_ref().map(|r| r.get("password_hash")).unwrap_or_else(||
        "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQxMjM0NTY3OA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA".into());
    let permit = security::password_permit()?;
    let verified = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        PasswordHash::new(&stored_hash).is_ok_and(|parsed| {
            Argon2::default()
                .verify_password(c.password.as_bytes(), &parsed)
                .is_ok()
        })
    })
    .await
    .map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not verify password.",
        )
    })?;
    let Some(row) = row else {
        security::audit(&s.db, None, "login_failed").await;
        return Err(ApiError(
            StatusCode::UNAUTHORIZED,
            "Invalid username or password.",
        ));
    };
    if row.get::<Option<DateTime<Utc>>, _>("disabled_at").is_some() || !verified {
        security::audit(&s.db, Some(row.get("id")), "login_failed").await;
        return Err(ApiError(
            StatusCode::UNAUTHORIZED,
            "Invalid username or password.",
        ));
    }
    security::audit(&s.db, Some(row.get("id")), "login_succeeded").await;
    auth_response(&s.db, row.get("id")).await
}

const GOOGLE_CLIENT_ID: &str = "856333569216-so7t6ed8cfjf0hkr40q0bv5s6t0icbau.apps.googleusercontent.com";

#[derive(serde::Deserialize)]
struct GoogleLoginInput { id_token: String, nonce: String }
#[derive(serde::Deserialize)]
struct GoogleJwkSet { keys: Vec<GoogleJwk> }
#[derive(serde::Deserialize)]
struct GoogleJwk { kid: String, n: String, e: String }
#[derive(serde::Deserialize)]
struct GoogleClaims {
    iss: String,
    aud: serde_json::Value,
    exp: i64,
    sub: String,
    email: String,
    email_verified: bool,
    #[serde(default)] azp: Option<String>,
    #[serde(default)] name: String,
    nonce: String,
}

async fn google_login(State(s): State<AppState>, Json(input): Json<GoogleLoginInput>) -> ApiResult<Json<AuthResponse>> {
    use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
    use ring::signature::{RsaPublicKeyComponents, RSA_PKCS1_2048_8192_SHA256};
    if input.id_token.len() > 8192 { return Err(ApiError(StatusCode::UNAUTHORIZED, "Invalid Google identity token.")); }
    let parts: Vec<&str> = input.id_token.split('.').collect();
    if parts.len() != 3 { return Err(ApiError(StatusCode::UNAUTHORIZED, "Invalid Google identity token.")); }
    let header: serde_json::Value = URL_SAFE_NO_PAD.decode(parts[0]).ok().and_then(|b| serde_json::from_slice(&b).ok())
        .ok_or(ApiError(StatusCode::UNAUTHORIZED, "Invalid Google identity token."))?;
    if header.get("alg").and_then(|v| v.as_str()) != Some("RS256") { return Err(ApiError(StatusCode::UNAUTHORIZED, "Unsupported Google identity token.")); }
    let kid = header.get("kid").and_then(|v| v.as_str()).ok_or(ApiError(StatusCode::UNAUTHORIZED, "Invalid Google identity token."))?;
    let keys: GoogleJwkSet = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(std::time::Duration::from_secs(8)).build()
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "Google sign-in verification is unavailable."))?
        .get("https://www.googleapis.com/oauth2/v3/certs").send().await
        .map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "Google sign-in verification is unavailable."))?
        .error_for_status().map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "Google sign-in verification is unavailable."))?
        .json().await.map_err(|_| ApiError(StatusCode::SERVICE_UNAVAILABLE, "Google sign-in verification is unavailable."))?;
    let jwk = keys.keys.iter().find(|key| key.kid == kid).ok_or(ApiError(StatusCode::UNAUTHORIZED, "Google signing key was not recognized."))?;
    let modulus = URL_SAFE_NO_PAD.decode(&jwk.n).map_err(|_| ApiError(StatusCode::UNAUTHORIZED, "Invalid Google signing key."))?;
    let exponent = URL_SAFE_NO_PAD.decode(&jwk.e).map_err(|_| ApiError(StatusCode::UNAUTHORIZED, "Invalid Google signing key."))?;
    let signature = URL_SAFE_NO_PAD.decode(parts[2]).map_err(|_| ApiError(StatusCode::UNAUTHORIZED, "Invalid Google signature."))?;
    RsaPublicKeyComponents { n: &modulus, e: &exponent }.verify(&RSA_PKCS1_2048_8192_SHA256, format!("{}.{}", parts[0], parts[1]).as_bytes(), &signature)
        .map_err(|_| ApiError(StatusCode::UNAUTHORIZED, "Google identity token signature is invalid."))?;
    let claims: GoogleClaims = URL_SAFE_NO_PAD.decode(parts[1]).ok().and_then(|b| serde_json::from_slice(&b).ok())
        .ok_or(ApiError(StatusCode::UNAUTHORIZED, "Invalid Google identity token."))?;
    let client_id = std::env::var("GOOGLE_OAUTH_CLIENT_ID").unwrap_or_else(|_| GOOGLE_CLIENT_ID.into());
    let audience_matches = claims.aud.as_str() == Some(client_id.as_str())
        || claims.aud.as_array().is_some_and(|values| values.iter().any(|v| v.as_str() == Some(client_id.as_str())) && claims.azp.as_deref() == Some(client_id.as_str()));
    if !["accounts.google.com", "https://accounts.google.com"].contains(&claims.iss.as_str()) || !audience_matches || claims.exp <= Utc::now().timestamp() || claims.sub.is_empty() || !claims.email_verified || claims.nonce != input.nonce {
        return Err(ApiError(StatusCode::UNAUTHORIZED, "Google identity token is expired or has invalid account details."));
    }
    let email = validate_email(&claims.email)?;
    let user_id: Uuid;
    let mut tx = s.db.begin().await.map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable."))?;
    if let Some(row) = sqlx::query("SELECT id,disabled_at FROM users WHERE google_sub=$1").bind(&claims.sub).fetch_optional(&mut *tx).await.map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable."))? {
        if row.get::<Option<DateTime<Utc>>, _>("disabled_at").is_some() { return Err(ApiError(StatusCode::FORBIDDEN, "This account is disabled.")); }
        user_id = row.get("id");
    } else if let Some(row) = sqlx::query("SELECT id,google_sub,disabled_at FROM users WHERE lower(email)=lower($1)").bind(&email).fetch_optional(&mut *tx).await.map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable."))? {
        if row.get::<Option<DateTime<Utc>>, _>("disabled_at").is_some() { return Err(ApiError(StatusCode::FORBIDDEN, "This account is disabled.")); }
        if row.get::<Option<String>, _>("google_sub").is_some() { return Err(ApiError(StatusCode::CONFLICT, "This email is already linked to another Google account.")); }
        user_id = row.get("id");
        sqlx::query("UPDATE users SET google_sub=$1 WHERE id=$2").bind(&claims.sub).bind(user_id).execute(&mut *tx).await.map_err(|_| ApiError(StatusCode::CONFLICT, "Could not link this Google account."))?;
    } else {
        user_id = Uuid::new_v4();
        let username = format!("google_{}", &user_id.simple().to_string()[..16]);
        let display_name = claims.name.trim();
        let display_name = if display_name.is_empty() { email.split('@').next().unwrap_or("Player") } else { display_name };
        let display_name = display_name.chars().take(64).collect::<String>();
        let unusable_hash = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQxMjM0NTY3OA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
        sqlx::query("INSERT INTO users(id,username,email,password_hash,google_sub,username_chosen) VALUES($1,$2,$3,$4,$5,FALSE)").bind(user_id).bind(username).bind(&email).bind(unusable_hash).bind(&claims.sub).execute(&mut *tx).await.map_err(|_| ApiError(StatusCode::CONFLICT, "Could not create the Google account."))?;
        sqlx::query("INSERT INTO profiles(user_id,display_name) VALUES($1,$2)").bind(user_id).bind(display_name).execute(&mut *tx).await.map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not create profile."))?;
    }
    tx.commit().await.map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not save Google account."))?;
    security::audit(&s.db, Some(user_id), "google_login_succeeded").await;
    auth_response(&s.db, user_id).await
}
pub(crate) async fn authenticated(db: &PgPool, headers: &HeaderMap) -> ApiResult<Uuid> {
    let raw = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .filter(|v| v.len() == 64)
        .ok_or(ApiError(
            StatusCode::UNAUTHORIZED,
            "Authentication required.",
        ))?;
    let row=sqlx::query("UPDATE sessions s SET last_seen_at=now() FROM users u WHERE s.token_hash=$1 AND s.user_id=u.id AND s.revoked_at IS NULL AND s.expires_at>now() AND u.disabled_at IS NULL RETURNING s.user_id").bind(token_hash(raw)).fetch_optional(db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Database unavailable."))?.ok_or(ApiError(StatusCode::UNAUTHORIZED,"Session is invalid or expired."))?;
    Ok(row.get("user_id"))
}
async fn logout(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<StatusCode> {
    let id = authenticated(&s.db, &headers).await?;
    let token = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("");
    sqlx::query("UPDATE sessions SET revoked_at=now() WHERE token_hash=$1 AND user_id=$2")
        .bind(token_hash(token))
        .bind(id)
        .execute(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not revoke session.",
            )
        })?;
    security::audit(&s.db, Some(id), "logout").await;
    Ok(StatusCode::NO_CONTENT)
}
async fn get_profile(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Profile>> {
    let id = authenticated(&s.db, &headers).await?;
    let row=sqlx::query("SELECT u.id,u.username,u.username_chosen,u.created_at,p.display_name FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.id=$1").bind(id).fetch_one(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not load profile."))?;
    Ok(Json(profile(&row)))
}
async fn update_profile(
    State(s): State<AppState>,
    headers: HeaderMap,
    Json(update): Json<ProfileUpdate>,
) -> ApiResult<Json<Profile>> {
    let id = authenticated(&s.db, &headers).await?;
    if let Some(username) = update.username {
        let username = username.trim().to_ascii_lowercase();
        if !(3..=32).contains(&username.len()) || !username.chars().all(|x| x.is_ascii_alphanumeric() || x == '_' || x == '-') {
            return Err(ApiError(StatusCode::BAD_REQUEST, "Username must be 3–32 letters, numbers, _ or -."));
        }
        let result = sqlx::query("UPDATE users SET username=$1,username_chosen=TRUE WHERE id=$2")
            .bind(&username).bind(id).execute(&s.db).await;
        if let Err(error) = result {
            if error.as_database_error().is_some_and(|db| db.code().as_deref() == Some("23505")) {
                return Err(ApiError(StatusCode::CONFLICT, "That username is already taken. Try another one."));
            }
            return Err(ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not save username."));
        }
    }
    if let Some(display_name) = update.display_name {
        let name = display_name.trim();
        if name.is_empty() || name.chars().count() > 32 {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "Display name must contain 1–32 characters.",
            ));
        }
        sqlx::query("UPDATE profiles SET display_name=$1,updated_at=now() WHERE user_id=$2")
            .bind(name)
            .bind(id)
            .execute(&s.db)
            .await
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not update profile.",
                )
            })?;
    }
    get_profile(State(s), headers).await
}
async fn websocket(State(s): State<AppState>, ws: WebSocketUpgrade) -> impl IntoResponse {
    ws.max_message_size(4096)
        .on_upgrade(move |socket| websocket_session(socket, s))
}
async fn websocket_session(mut socket: WebSocket, s: AppState) {
    let handshake = tokio::time::timeout(std::time::Duration::from_secs(5), socket.recv()).await;
    let Ok(Some(Ok(Message::Text(raw)))) = handshake else {
        return;
    };
    let Ok(ClientEvent::Authenticate { token }) = serde_json::from_str::<ClientEvent>(&raw) else {
        let _ = socket
            .send(Message::Text(
                serde_json::to_string(&ServerEvent::Error {
                    code: "auth_required".into(),
                    message: "Authenticate before subscribing.".into(),
                })
                .unwrap()
                .into(),
            ))
            .await;
        return;
    };
    let Ok(auth_header) = format!("Bearer {token}").parse() else {
        return;
    };
    let headers = HeaderMap::from_iter([(axum::http::header::AUTHORIZATION, auth_header)]);
    let Ok(user_id) = authenticated(&s.db, &headers).await else {
        let _ = socket
            .send(Message::Text(
                serde_json::to_string(&ServerEvent::Error {
                    code: "session_invalid".into(),
                    message: "Session is invalid or expired.".into(),
                })
                .unwrap()
                .into(),
            ))
            .await;
        return;
    };
    let _ = socket
        .send(Message::Text(
            serde_json::to_string(&ServerEvent::Authenticated {
                user_id: user_id.to_string(),
            })
            .unwrap()
            .into(),
        ))
        .await;
    let mut presence_events = s.presence.subscribe();
    let mut heartbeat_deadline = tokio::time::interval(std::time::Duration::from_secs(15));
    let mut last_heartbeat = std::time::Instant::now();
    if s.connection_opened(user_id) {
        let _ = s.presence.send(ServerEvent::Presence {
            user_id: user_id.to_string(),
            online: true,
        });
        let _ = sqlx::query(
            "INSERT INTO security_events(user_id,event_type) VALUES($1,'presence_online')",
        )
        .bind(user_id)
        .execute(&s.db)
        .await;
    }
    for online_user in s.online_users() {
        if online_user != user_id
            && social::can_see_presence(&s.db, user_id, online_user)
                .await
                .unwrap_or(false)
        {
            let event = ServerEvent::Presence {
                user_id: online_user.to_string(),
                online: true,
            };
            if socket
                .send(Message::Text(serde_json::to_string(&event).unwrap().into()))
                .await
                .is_err()
            {
                break;
            }
        }
    }
    loop {
        tokio::select! {
            message = socket.recv() => match message {
                Some(Ok(Message::Text(raw))) => match serde_json::from_str::<ClientEvent>(&raw) {
                    Ok(ClientEvent::Heartbeat) => {
                        if authenticated(&s.db, &headers).await.is_err() { break; }
                        last_heartbeat = std::time::Instant::now();
                        let _ = socket.send(Message::Text(serde_json::to_string(&ServerEvent::HeartbeatAck).unwrap().into())).await;
                    }
                    Ok(ClientEvent::Typing { channel_id, is_typing }) => {
                        if authenticated(&s.db, &headers).await.is_err() { break; }
                        if let Ok(event) = social::typing_event(&s.db, user_id, &channel_id, is_typing).await {
                            let _ = s.presence.send(event);
                        }
                    }
                    _ => {}
                },
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                _ => {}
            },
            event = presence_events.recv() => if let Ok(event) = event {
                let visible = match &event {
                    ServerEvent::Soundboard { recipients, .. } => recipients.iter().any(|recipient| recipient == &user_id.to_string()),
                    ServerEvent::Social { recipients, .. } => recipients.iter().any(|recipient| recipient == &user_id.to_string()),
                    ServerEvent::Presence { user_id: other, .. } => {
                        match Uuid::parse_str(other) {
                            Ok(other_id) if other_id != user_id => social::can_see_presence(&s.db, user_id, other_id).await.unwrap_or(false),
                            _ => false,
                        }
                    }
                    _ => true,
                };
                if visible && authenticated(&s.db, &headers).await.is_err() { break; }
                if visible && socket.send(Message::Text(serde_json::to_string(&event).unwrap().into())).await.is_err() {
                    break;
                }
            },
            _ = heartbeat_deadline.tick() => {
                if last_heartbeat.elapsed() > std::time::Duration::from_secs(60)
                    || authenticated(&s.db, &headers).await.is_err() { break; }
            }
        }
    }
    if s.connection_closed(user_id) {
        let _ = s.presence.send(ServerEvent::Presence {
            user_id: user_id.to_string(),
            online: false,
        });
        let _ = sqlx::query(
            "INSERT INTO security_events(user_id,event_type) VALUES($1,'presence_offline')",
        )
        .bind(user_id)
        .execute(&s.db)
        .await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credentials_are_validated_at_the_api_boundary() {
        assert!(validate_credentials(&Registration {
            username: "player_1".into(),
            email: "player@example.com".into(),
            password: "long-enough-password".into()
        })
        .is_ok());
        assert!(validate_credentials(&Registration {
            username: "x".into(),
            email: "player@example.com".into(),
            password: "long-enough-password".into()
        })
        .is_err());
        assert!(validate_credentials(&Registration {
            username: "player".into(),
            email: "player@example.com".into(),
            password: "short".into()
        })
        .is_err());
        assert!(validate_credentials(&Registration {
            username: "bad name".into(),
            email: "player@example.com".into(),
            password: "long-enough-password".into()
        })
        .is_err());
        assert!(validate_email("player@example.com").is_ok());
        assert!(validate_email("not-an-email").is_err());
    }

    #[test]
    fn registration_accepts_eight_to_128_password_characters() {
        for (password, valid) in [
            ("1234567".to_owned(), false),
            ("12345678".to_owned(), true),
            ("é".repeat(8), true),
            ("a".repeat(128), true),
            ("a".repeat(129), false),
        ] {
            let credentials = Registration {
                username: "player".into(),
                email: "player@example.com".into(),
                password,
            };
            assert_eq!(validate_credentials(&credentials).is_ok(), valid);
        }
    }

    #[test]
    fn stored_token_is_one_way_hashed_and_random() {
        let first = create_token();
        let second = create_token();
        assert_eq!(first.len(), 64);
        assert_ne!(first, second);
        assert_ne!(token_hash(&first), first.as_bytes());
    }

    #[tokio::test]
    async fn presence_stays_online_until_the_last_session_disconnects() {
        let db = PgPool::connect_lazy("postgres://gcc:gcc_local_dev@127.0.0.1:1/gcc_communication")
            .unwrap();
        let (presence, _) = broadcast::channel(8);
        let state = AppState::new(db, presence);
        let user_id = Uuid::new_v4();

        assert!(state.connection_opened(user_id));
        assert!(!state.connection_opened(user_id));
        assert_eq!(state.online_users(), vec![user_id]);
        assert!(!state.connection_closed(user_id));
        assert_eq!(state.online_users(), vec![user_id]);
        assert!(state.connection_closed(user_id));
        assert!(state.online_users().is_empty());
    }

    #[tokio::test]
    async fn protected_profile_api_rejects_requests_without_a_session() {
        use tower::ServiceExt;
        let db = PgPool::connect_lazy("postgres://gcc:gcc_local_dev@127.0.0.1:1/gcc_communication")
            .unwrap();
        let (presence, _) = broadcast::channel(8);
        let response = build_router(AppState::new(db, presence))
            .oneshot(
                axum::http::Request::builder()
                    .uri("/v1/me")
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn community_message_and_notification_apis_reject_anonymous_requests() {
        use tower::ServiceExt;
        let db = PgPool::connect_lazy("postgres://gcc:gcc_local_dev@127.0.0.1:1/gcc_communication")
            .unwrap();
        let (presence, _) = broadcast::channel(8);
        let app = build_router(AppState::new(db, presence));
        let id = "00000000-0000-0000-0000-000000000001";
        let community = format!("/v1/communities/{id}");
        let channel = format!("/v1/channels/{id}");
        let message = format!("/v1/messages/{id}");
        let conversation = format!("/v1/conversations/{id}");
        let notification = format!("/v1/notifications/{id}/read");
        let report = format!("/v1/reports/{id}");
        for protected in [
            ("GET", "/v1/communities", "{}"),
            ("POST", "/v1/communities", r#"{"name":"private"}"#),
            ("GET", community.as_str(), "{}"),
            ("GET", format!("{community}/members").as_str(), "{}"),
            ("GET", format!("{community}/roles").as_str(), "{}"),
            ("GET", format!("{community}/categories").as_str(), "{}"),
            ("GET", format!("{community}/channels").as_str(), "{}"),
            ("GET", format!("{community}/invites").as_str(), "{}"),
            ("GET", format!("{channel}/messages").as_str(), "{}"),
            (
                "POST",
                format!("{channel}/messages").as_str(),
                r#"{"body":"x"}"#,
            ),
            (
                "POST",
                format!("{channel}/typing").as_str(),
                r#"{"is_typing":true}"#,
            ),
            ("POST", format!("{channel}/read").as_str(), "{}"),
            ("PATCH", message.as_str(), r#"{"body":"x"}"#),
            (
                "POST",
                format!("{message}/reactions").as_str(),
                r#"{"emoji":"👍"}"#,
            ),
            ("GET", "/v1/friends", "{}"),
            ("POST", "/v1/friends", r#"{"username":"other"}"#),
            ("POST", format!("/v1/friends/{id}/accept").as_str(), "{}"),
            ("GET", "/v1/conversations", "{}"),
            (
                "POST",
                "/v1/conversations",
                r#"{"user_ids":["00000000-0000-0000-0000-000000000001"]}"#,
            ),
            ("GET", format!("{conversation}/messages").as_str(), "{}"),
            (
                "POST",
                format!("{conversation}/messages").as_str(),
                r#"{"body":"x"}"#,
            ),
            ("POST", format!("{conversation}/read").as_str(), "{}"),
            ("POST", format!("/v1/blocks/{id}").as_str(), "{}"),
            (
                "POST",
                "/v1/reports",
                r#"{"reported_user_id":"00000000-0000-0000-0000-000000000001","reason":"test"}"#,
            ),
            ("GET", "/v1/reports", "{}"),
            ("PATCH", report.as_str(), r#"{"status":"closed"}"#),
            ("GET", "/v1/notifications", "{}"),
            ("GET", "/v1/party-invitations", "{}"),
            ("GET", "/v1/parties", "{}"),
            (
                "POST",
                "/v1/parties/00000000-0000-0000-0000-000000000001/voice-token",
                "{}",
            ),
            ("GET", "/v1/steam/link", "{}"),
            ("POST", "/v1/steam/link/start", "{}"),
            ("POST", "/v1/steam/link/confirm", r#"{"code":"test"}"#),
            ("DELETE", "/v1/steam/link", "{}"),
            ("GET", "/v1/steam/friends", "{}"),
            ("GET", "/v1/friend-links", "{}"),
            ("POST", "/v1/friend-links", "{}"),
            ("POST", "/v1/friend-links/accept", r#"{"code":"test"}"#),
            (
                "DELETE",
                "/v1/friend-links/00000000-0000-0000-0000-000000000001",
                "{}",
            ),
            (
                "POST",
                "/v1/party-invitations",
                r#"{"recipient_id":"00000000-0000-0000-0000-000000000001"}"#,
            ),
            (
                "POST",
                "/v1/party-invitations/00000000-0000-0000-0000-000000000001/accept",
                "{}",
            ),
            (
                "POST",
                "/v1/party-invitations/00000000-0000-0000-0000-000000000001/decline",
                "{}",
            ),
            (
                "DELETE",
                "/v1/party-invitations/00000000-0000-0000-0000-000000000001",
                "{}",
            ),
            ("POST", notification.as_str(), "{}"),
            ("GET", "/v1/notification-preferences", "{}"),
            (
                "POST",
                "/v1/notification-preferences",
                r#"{"kind":"test","enabled":true}"#,
            ),
        ] {
            let response = app
                .clone()
                .oneshot(
                    axum::http::Request::builder()
                        .method(protected.0)
                        .uri(protected.1)
                        .header("content-type", "application/json")
                        .body(axum::body::Body::from(protected.2))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(
                response.status(),
                StatusCode::UNAUTHORIZED,
                "{} {} must require an account",
                protected.0,
                protected.1
            );
        }
    }

    #[tokio::test]
    #[ignore = "requires an isolated PostgreSQL database via TEST_DATABASE_URL"]
    async fn registration_login_profile_and_logout_round_trip() {
        use futures_util::{SinkExt, StreamExt};
        use tower::ServiceExt;
        let database_url = env::var("TEST_DATABASE_URL")
            .expect("set TEST_DATABASE_URL to an isolated test database");
        let db = PgPool::connect(&database_url).await.unwrap();
        sqlx::migrate!().run(&db).await.unwrap();
        let (presence, _) = broadcast::channel(16);
        let app = build_router(AppState::new(db.clone(), presence));
        let username = format!("t_{}", &Uuid::new_v4().simple().to_string()[..20]);
        let email = format!("{username}@example.test");
        let password = "test1234";
        let response = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .method("POST")
                    .uri("/v1/auth/register")
                    .header("content-type", "application/json")
                    .body(axum::body::Body::from(
                        serde_json::json!({"username":username,"email":email,"password":password})
                            .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::CREATED);
        let registered: AuthResponse = serde_json::from_slice(
            &axum::body::to_bytes(response.into_body(), 8192)
                .await
                .unwrap(),
        )
        .unwrap();
        let response = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .uri("/v1/me")
                    .header("authorization", format!("Bearer {}", registered.token))
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);

        let (presence, _) = broadcast::channel(16);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let websocket_db = db.clone();
        tokio::spawn(async move {
            let _ = axum::serve(
                listener,
                build_router(AppState::new(websocket_db, presence)),
            )
            .await;
        });
        let (mut socket, _) = tokio_tungstenite::connect_async(format!("ws://{address}/v1/events"))
            .await
            .unwrap();
        socket
            .send(tokio_tungstenite::tungstenite::Message::Text(
                serde_json::to_string(&ClientEvent::Authenticate {
                    token: registered.token.clone(),
                })
                .unwrap()
                .into(),
            ))
            .await
            .unwrap();
        let auth_reply = tokio::time::timeout(std::time::Duration::from_secs(2), socket.next())
            .await
            .unwrap()
            .unwrap()
            .unwrap()
            .into_text()
            .unwrap();
        assert!(matches!(
            serde_json::from_str::<ServerEvent>(&auth_reply).unwrap(),
            ServerEvent::Authenticated { .. }
        ));
        socket
            .send(tokio_tungstenite::tungstenite::Message::Text(
                serde_json::to_string(&ClientEvent::Heartbeat)
                    .unwrap()
                    .into(),
            ))
            .await
            .unwrap();
        let heartbeat_acknowledged =
            tokio::time::timeout(std::time::Duration::from_secs(2), async {
                while let Some(Ok(message)) = socket.next().await {
                    if let Ok(ServerEvent::HeartbeatAck) = serde_json::from_str::<ServerEvent>(
                        &message.into_text().unwrap_or_default(),
                    ) {
                        return true;
                    }
                }
                false
            })
            .await
            .unwrap();
        assert!(heartbeat_acknowledged);

        let response = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .method("PATCH")
                    .uri("/v1/me")
                    .header("authorization", format!("Bearer {}", registered.token))
                    .header("content-type", "application/json")
                    .body(axum::body::Body::from(
                        "{\"display_name\":\"Updated Player\"}",
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let response = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .method("POST")
                    .uri("/v1/auth/logout")
                    .header("authorization", format!("Bearer {}", registered.token))
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NO_CONTENT);
        let response = app
            .clone()
            .oneshot(
                axum::http::Request::builder()
                    .uri("/v1/me")
                    .header("authorization", format!("Bearer {}", registered.token))
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        let response = app
            .oneshot(
                axum::http::Request::builder()
                    .method("POST")
                    .uri("/v1/auth/login")
                    .header("content-type", "application/json")
                    .body(axum::body::Body::from(
                        serde_json::json!({"email_or_username":email,"password":password})
                            .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let logged_in: AuthResponse = serde_json::from_slice(
            &axum::body::to_bytes(response.into_body(), 8192)
                .await
                .unwrap(),
        )
        .unwrap();
        sqlx::query("DELETE FROM users WHERE id=$1")
            .bind(Uuid::parse_str(&registered.profile.id).unwrap())
            .execute(&db)
            .await
            .unwrap();
        assert_ne!(registered.token, logged_in.token);
    }

    #[tokio::test]
    async fn websocket_rejects_an_unauthenticated_event_stream() {
        use futures_util::{SinkExt, StreamExt};
        let db = PgPool::connect_lazy("postgres://gcc:gcc_local_dev@127.0.0.1:1/gcc_communication")
            .unwrap();
        let (presence, _) = broadcast::channel(8);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let _ = axum::serve(listener, build_router(AppState::new(db, presence))).await;
        });
        let (mut socket, _) = tokio_tungstenite::connect_async(format!("ws://{address}/v1/events"))
            .await
            .unwrap();
        socket
            .send(tokio_tungstenite::tungstenite::Message::Text(
                "{\"type\":\"heartbeat\"}".into(),
            ))
            .await
            .unwrap();
        let reply = socket.next().await.unwrap().unwrap().into_text().unwrap();
        let event: ServerEvent = serde_json::from_str(&reply).unwrap();
        assert!(matches!(event, ServerEvent::Error { code, .. } if code == "auth_required"));
    }

    #[tokio::test]
    #[ignore = "requires an isolated PostgreSQL database via TEST_DATABASE_URL"]
    async fn two_authenticated_clients_receive_persisted_community_messages() {
        use futures_util::{SinkExt, StreamExt};
        use tower::ServiceExt;
        let database_url = env::var("TEST_DATABASE_URL").expect("set TEST_DATABASE_URL");
        let db = PgPool::connect(&database_url).await.unwrap();
        sqlx::migrate!().run(&db).await.unwrap();
        async fn make_user(db: &PgPool, username: &str) -> (Uuid, String) {
            let id = Uuid::new_v4();
            sqlx::query(
                "INSERT INTO users(id,username,email,password_hash) VALUES($1,$2,$3,'test-hash')",
            )
            .bind(id)
            .bind(username)
            .bind(format!("{username}@example.test"))
            .execute(db)
            .await
            .unwrap();
            sqlx::query("INSERT INTO profiles(user_id,display_name) VALUES($1,$2)")
                .bind(id)
                .bind(username)
                .execute(db)
                .await
                .unwrap();
            (id, insert_session(db, id).await.unwrap().0)
        }
        let first_name = format!("msg_a_{}", &Uuid::new_v4().simple().to_string()[..10]);
        let second_name = format!("msg_b_{}", &Uuid::new_v4().simple().to_string()[..10]);
        let (first_id, first_token) = make_user(&db, &first_name).await;
        let (second_id, second_token) = make_user(&db, &second_name).await;
        assert!(!social::can_see_presence(&db, first_id, second_id)
            .await
            .unwrap());
        sqlx::query(
            "INSERT INTO friendships(id,requester_id,addressee_id,state) VALUES($1,$2,$3,'accepted')",
        )
        .bind(Uuid::new_v4())
        .bind(first_id)
        .bind(second_id)
        .execute(&db)
        .await
        .unwrap();
        assert!(social::can_see_presence(&db, first_id, second_id)
            .await
            .unwrap());
        sqlx::query("INSERT INTO user_blocks(blocker_id,blocked_id) VALUES($1,$2)")
            .bind(first_id)
            .bind(second_id)
            .execute(&db)
            .await
            .unwrap();
        assert!(!social::can_see_presence(&db, first_id, second_id)
            .await
            .unwrap());
        sqlx::query("DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2")
            .bind(first_id)
            .bind(second_id)
            .execute(&db)
            .await
            .unwrap();
        let (presence, _) = broadcast::channel(64);
        let app = build_router(AppState::new(db.clone(), presence));
        async fn request(
            app: axum::Router,
            method: &str,
            path: &str,
            token: Option<&str>,
            body: serde_json::Value,
        ) -> (StatusCode, serde_json::Value) {
            let mut builder = axum::http::Request::builder()
                .method(method)
                .uri(path)
                .header("content-type", "application/json");
            if let Some(token) = token {
                builder = builder.header("authorization", format!("Bearer {token}"));
            }
            let response = app
                .oneshot(
                    builder
                        .body(axum::body::Body::from(body.to_string()))
                        .unwrap(),
                )
                .await
                .unwrap();
            let status = response.status();
            let bytes = axum::body::to_bytes(response.into_body(), 16_384)
                .await
                .unwrap();
            (
                status,
                serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null),
            )
        }
        let (status, conversation) = request(
            app.clone(),
            "POST",
            "/v1/conversations",
            Some(&first_token),
            serde_json::json!({"user_ids":[second_id.to_string()]}),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        let (status, conversations) = request(
            app.clone(),
            "GET",
            "/v1/conversations",
            Some(&first_token),
            serde_json::Value::Null,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let listed_conversation = conversations
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["id"] == conversation["id"])
            .expect("new direct conversation should be listed");
        assert!(listed_conversation["other_names"]
            .as_array()
            .unwrap()
            .iter()
            .any(|name| name == &serde_json::Value::String(second_name.clone())));
        let (status, community) = request(
            app.clone(),
            "POST",
            "/v1/communities",
            Some(&first_token),
            serde_json::json!({"name":"Two client test"}),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        let community_id = community["id"].as_str().unwrap();
        let (status, channels) = request(
            app.clone(),
            "GET",
            &format!("/v1/communities/{community_id}/channels"),
            Some(&first_token),
            serde_json::Value::Null,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        let channel_id = channels[0]["id"].as_str().unwrap();
        let (status, _) = request(
            app.clone(),
            "GET",
            &format!("/v1/communities/{community_id}/channels"),
            Some(&second_token),
            serde_json::Value::Null,
        )
        .await;
        assert_eq!(status, StatusCode::FORBIDDEN);
        let (_, invite) = request(
            app.clone(),
            "POST",
            &format!("/v1/communities/{community_id}/invites"),
            Some(&first_token),
            serde_json::json!({"expires_in_seconds":3600,"max_uses":2}),
        )
        .await;
        let code = invite["code"].as_str().unwrap();
        let (status, _) = request(
            app.clone(),
            "POST",
            &format!("/v1/invites/{code}/accept"),
            Some(&second_token),
            serde_json::Value::Null,
        )
        .await;
        assert_eq!(status, StatusCode::OK);

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server_app = app.clone();
        tokio::spawn(async move {
            let _ = axum::serve(listener, server_app).await;
        });
        let mut sockets = Vec::new();
        for token in [&first_token, &second_token] {
            let (mut socket, _) =
                tokio_tungstenite::connect_async(format!("ws://{address}/v1/events"))
                    .await
                    .unwrap();
            socket
                .send(tokio_tungstenite::tungstenite::Message::Text(
                    serde_json::json!({"type":"authenticate","token":token})
                        .to_string()
                        .into(),
                ))
                .await
                .unwrap();
            let reply = tokio::time::timeout(std::time::Duration::from_secs(2), socket.next())
                .await
                .unwrap()
                .unwrap()
                .unwrap()
                .into_text()
                .unwrap();
            assert!(matches!(
                serde_json::from_str::<ServerEvent>(&reply).unwrap(),
                ServerEvent::Authenticated { .. }
            ));
            sockets.push(socket);
        }
        let (status, sent) = request(
            app.clone(),
            "POST",
            &format!("/v1/channels/{channel_id}/messages"),
            Some(&first_token),
            serde_json::json!({"body":"Persisted two-client message"}),
        )
        .await;
        assert_eq!(status, StatusCode::CREATED);
        for socket in &mut sockets {
            let mut found = false;
            while let Ok(Some(Ok(message))) =
                tokio::time::timeout(std::time::Duration::from_secs(3), socket.next()).await
            {
                if let Ok(event) = serde_json::from_str::<serde_json::Value>(
                    &message.into_text().unwrap_or_default(),
                ) {
                    if event["event"]["type"] == "message_created"
                        && event["event"]["message"]["id"] == sent["id"]
                    {
                        found = true;
                        break;
                    }
                }
            }
            assert!(found, "each authorized client must receive the message");
        }
        let (status, history) = request(
            app,
            "GET",
            &format!("/v1/channels/{channel_id}/messages"),
            Some(&second_token),
            serde_json::Value::Null,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(history["items"][0]["body"], "Persisted two-client message");
        sqlx::query("DELETE FROM users WHERE id=$1 OR id=$2")
            .bind(first_id)
            .bind(second_id)
            .execute(&db)
            .await
            .unwrap();
    }

    #[test]
    fn database_migrations_are_embedded_and_ordered() {
        let migrations = sqlx::migrate!().iter().collect::<Vec<_>>();
        assert_eq!(migrations.len(), 9);
        assert_eq!(migrations[0].version, 1);
        assert_eq!(migrations[1].version, 2);
        assert_eq!(migrations[2].version, 3);
        assert_eq!(migrations[3].version, 4);
        assert_eq!(migrations[4].version, 5);
        assert_eq!(migrations[5].version, 6);
    }
}
