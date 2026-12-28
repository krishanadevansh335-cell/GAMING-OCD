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
use std::{env, net::SocketAddr};
use tokio::sync::broadcast;
use tower_http::{set_header::SetResponseHeaderLayer, trace::TraceLayer};
use uuid::Uuid;

mod voice;

#[derive(Clone)]
struct AppState {
    db: PgPool,
    presence: broadcast::Sender<ServerEvent>,
}
#[derive(Debug)]
struct ApiError(StatusCode, &'static str);
impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(serde_json::json!({"error":self.1}))).into_response()
    }
}
type ApiResult<T> = Result<T, ApiError>;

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
    let app = build_router(AppState { db, presence });
    let bind = env::var("GCC_COMMUNICATION_BIND").unwrap_or_else(|_| {
        env::var("PORT").map(|port| format!("0.0.0.0:{port}"))
            .unwrap_or_else(|_| "127.0.0.1:47832".into())
    });
    let addr: SocketAddr = bind.parse()?;
    let listener = tokio::net::TcpListener::bind(addr).await?;
    tracing::info!(%addr, "communication server listening");
    axum::serve(listener, app).await?;
    Ok(())
}

fn build_router(state: AppState) -> Router {
    Router::new()
        .merge(voice::router())
        .route(
            "/v1/health",
            get(|| async { Json(serde_json::json!({"status":"ok"})) }),
        )
        .route("/v1/auth/register", post(register))
        .route("/v1/auth/login", post(login))
        .route("/v1/auth/logout", post(logout))
        .route("/v1/me", get(get_profile).patch(update_profile))
        .route("/v1/events", get(websocket))
        .layer(DefaultBodyLimit::max(16 * 1024))
        .layer(SetResponseHeaderLayer::if_not_present(
            axum::http::header::X_CONTENT_TYPE_OPTIONS,
            axum::http::HeaderValue::from_static("nosniff"),
        ))
        .layer(TraceLayer::new_for_http())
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
    if !(12..=128).contains(&c.password.len()) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Password must be 12–128 characters.",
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

// Bound memory-intensive password work without blocking Tokio's I/O workers.
async fn password_work<F, T>(work: F) -> ApiResult<T>
where
    F: FnOnce() -> T + Send + 'static,
    T: Send + 'static,
{
    static SLOTS: std::sync::OnceLock<tokio::sync::Semaphore> = std::sync::OnceLock::new();
    let permit = SLOTS.get_or_init(|| tokio::sync::Semaphore::new(4)).try_acquire()
        .map_err(|_| ApiError(StatusCode::TOO_MANY_REQUESTS, "Authentication is busy. Try again shortly."))?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        work()
    }).await.map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Authentication failed."))
}
// Per-identifier protection supplements the public reverse proxy's IP limits.
fn allow_auth_attempt(identifier: &str) -> bool {
    use std::{collections::HashMap, sync::{Mutex, OnceLock}, time::{Duration, Instant}};
    static ATTEMPTS: OnceLock<Mutex<HashMap<Vec<u8>, (Instant, u32)>>> = OnceLock::new();
    let Ok(mut attempts) = ATTEMPTS.get_or_init(Default::default).lock() else { return false; };
    let now = Instant::now();
    attempts.retain(|_, (start, _)| now.duration_since(*start) < Duration::from_secs(60));
    let key = token_hash(&identifier.trim().to_ascii_lowercase());
    if attempts.len() >= 10000 && !attempts.contains_key(&key) { return false; }
    let entry = attempts.entry(key).or_insert((now, 0));
    entry.1 += 1;
    entry.1 <= 20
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
    let row=sqlx::query("SELECT u.id,u.username,u.created_at,p.display_name FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.id=$1").bind(user_id).fetch_one(db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not load profile."))?;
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
    if !allow_auth_attempt(&email) {
        return Err(ApiError(StatusCode::TOO_MANY_REQUESTS, "Too many attempts. Try again later."));
    }
    let username = c.username.trim().to_ascii_lowercase();
    let password = c.password.clone();
    let hash = password_work(move || {
        let salt = SaltString::generate(&mut OsRng);
        Argon2::default().hash_password(password.as_bytes(), &salt).map(|hash| hash.to_string())
    }).await?.map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not hash password."))?;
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
    if c.password.len() > 128 || c.email_or_username.trim().len() > 254 {
        return Err(ApiError(
            StatusCode::UNAUTHORIZED,
            "Invalid username or password.",
        ));
    }
    let identity = c.email_or_username.trim().to_ascii_lowercase();
    if !allow_auth_attempt(&identity) {
        return Err(ApiError(StatusCode::TOO_MANY_REQUESTS, "Too many attempts. Try again later."));
    }
    let row = sqlx::query("SELECT id,password_hash,disabled_at FROM users WHERE lower(username)=$1 OR lower(email)=$1")
        .bind(identity)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Database unavailable."))?
        .ok_or(ApiError(
            StatusCode::UNAUTHORIZED,
            "Invalid username or password.",
        ))?;
    let stored_hash: String = row.get("password_hash");
    if row.get::<Option<DateTime<Utc>>, _>("disabled_at").is_some() {
        return Err(ApiError(StatusCode::UNAUTHORIZED, "Invalid username or password."));
    }
    let password = c.password;
    let verified = password_work(move || {
        PasswordHash::new(&stored_hash).is_ok_and(|parsed|
            Argon2::default().verify_password(password.as_bytes(), &parsed).is_ok())
    }).await?;
    if !verified {
        return Err(ApiError(
            StatusCode::UNAUTHORIZED,
            "Invalid username or password.",
        ));
    }
    auth_response(&s.db, row.get("id")).await
}
async fn authenticated(db: &PgPool, headers: &HeaderMap) -> ApiResult<Uuid> {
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
    Ok(StatusCode::NO_CONTENT)
}
async fn get_profile(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Profile>> {
    let id = authenticated(&s.db, &headers).await?;
    let row=sqlx::query("SELECT u.id,u.username,u.created_at,p.display_name FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.id=$1").bind(id).fetch_one(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not load profile."))?;
    Ok(Json(profile(&row)))
}
async fn update_profile(
    State(s): State<AppState>,
    headers: HeaderMap,
    Json(update): Json<ProfileUpdate>,
) -> ApiResult<Json<Profile>> {
    let id = authenticated(&s.db, &headers).await?;
    let name = update.display_name.trim();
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
    let _ = s.presence.send(ServerEvent::Presence {
        user_id: user_id.to_string(),
        online: true,
    });
    let _ =
        sqlx::query("INSERT INTO security_events(user_id,event_type) VALUES($1,'presence_online')")
            .bind(user_id)
            .execute(&s.db)
            .await;
    loop {
        tokio::select! {
            message = socket.recv() => match message {
                Some(Ok(Message::Text(raw))) if matches!(serde_json::from_str::<ClientEvent>(&raw), Ok(ClientEvent::Heartbeat)) => {
                    if authenticated(&s.db, &headers).await.is_err() { break; }
                    last_heartbeat = std::time::Instant::now();
                    let _ = socket.send(Message::Text(serde_json::to_string(&ServerEvent::HeartbeatAck).unwrap().into())).await;
                }
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                _ => {}
            },
            event = presence_events.recv() => if let Ok(event) = event {
                let _ = socket.send(Message::Text(serde_json::to_string(&event).unwrap().into())).await;
            },
            _ = heartbeat_deadline.tick() => if last_heartbeat.elapsed() > std::time::Duration::from_secs(60) { break; }
        }
    }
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
    fn stored_token_is_one_way_hashed_and_random() {
        let first = create_token();
        let second = create_token();
        assert_eq!(first.len(), 64);
        assert_ne!(first, second);
        assert_ne!(token_hash(&first), first.as_bytes());
    }

    #[tokio::test]
    async fn protected_profile_api_rejects_requests_without_a_session() {
        use tower::ServiceExt;
        let db = PgPool::connect_lazy("postgres://gcc:gcc_local_dev@127.0.0.1:1/gcc_communication")
            .unwrap();
        let (presence, _) = broadcast::channel(8);
        let response = build_router(AppState { db, presence })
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
    #[ignore = "requires an isolated PostgreSQL database via TEST_DATABASE_URL"]
    async fn registration_login_profile_and_logout_round_trip() {
        use futures_util::{SinkExt, StreamExt};
        use tower::ServiceExt;
        let database_url = env::var("TEST_DATABASE_URL")
            .expect("set TEST_DATABASE_URL to an isolated test database");
        let db = PgPool::connect(&database_url).await.unwrap();
        sqlx::migrate!().run(&db).await.unwrap();
        let (presence, _) = broadcast::channel(16);
        let app = build_router(AppState {
            db: db.clone(),
            presence,
        });
        let username = format!("t_{}", &Uuid::new_v4().simple().to_string()[..20]);
        let email = format!("{username}@example.test");
        let password = "Correct-Horse-42-Orange";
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
                build_router(AppState {
                    db: websocket_db,
                    presence,
                }),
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
            let _ = axum::serve(listener, build_router(AppState { db, presence })).await;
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

    #[test]
    fn database_migrations_are_embedded_and_ordered() {
        let migrations = sqlx::migrate!().iter().collect::<Vec<_>>();
        assert_eq!(migrations.len(), 4);
        assert_eq!(migrations[0].version, 1);
        assert_eq!(migrations[1].version, 2);
        assert_eq!(migrations[2].version, 3);
        assert_eq!(migrations[3].version, 4);
    }
}
