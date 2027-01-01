use axum::{
    extract::{DefaultBodyLimit, State},
    http::{header, HeaderMap, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use qrcode::{render::svg, QrCode};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    path::Path,
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};
use tauri::Emitter;
use tokio::sync::oneshot;
use uuid::Uuid;

#[tauri::command]
pub fn deck_launch_application(path: String) -> Result<(), String> {
    let path = Path::new(&path);
    if !path.is_absolute() || !path.is_file() {
        return Err("Choose an existing application file.".into());
    }
    #[cfg(windows)]
    if !path
        .extension()
        .and_then(|s| s.to_str())
        .is_some_and(|s| s.eq_ignore_ascii_case("exe"))
    {
        return Err("Choose a Windows executable.".into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if path
            .metadata()
            .map_err(|e| e.to_string())?
            .permissions()
            .mode()
            & 0o111
            == 0
        {
            return Err("Choose an executable application.".into());
        }
    }
    std::process::Command::new(path)
        .spawn()
        .map_err(|e| format!("Could not launch application: {e}"))?;
    Ok(())
}

struct PhoneState {
    origin: String,
    pairing: Option<(String, Instant)>,
    session: Option<(String, Instant)>,
    labels: Vec<String>,
    app: tauri::AppHandle,
}
type Shared = Arc<Mutex<PhoneState>>;
struct Server {
    state: Shared,
    stop: oneshot::Sender<()>,
}
static SERVER: OnceLock<Mutex<Option<Server>>> = OnceLock::new();
fn server() -> &'static Mutex<Option<Server>> {
    SERVER.get_or_init(|| Mutex::new(None))
}
fn token() -> String {
    Uuid::new_v4().simple().to_string()
}
fn valid_origin(headers: &HeaderMap, state: &PhoneState) -> bool {
    headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()) == Some(state.origin.as_str())
}
fn authenticated(headers: &HeaderMap, state: &PhoneState) -> bool {
    let Some((token, expiry)) = &state.session else {
        return false;
    };
    if *expiry <= Instant::now() {
        return false;
    }
    headers
        .get(header::COOKIE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|cookies| {
            cookies
                .split(';')
                .any(|cookie| cookie.trim() == format!("onyx_deck={token}"))
        })
}
fn origin_from_url(input: &str) -> Result<String, String> {
    let url = reqwest::Url::parse(input.trim()).map_err(|_| "Enter a valid HTTPS origin.")?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path() != "/"
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Use an HTTPS origin without a path, credentials or query.".into());
    }
    Ok(url.origin().ascii_serialization())
}
fn labels_valid(labels: &[String]) -> bool {
    labels.len() == 12 && labels.iter().all(|s| s.chars().count() <= 80)
}
async fn home() -> Response {
    ([
        (header::CACHE_CONTROL, "no-store"),
        (header::CONTENT_SECURITY_POLICY, "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'"),
        (header::REFERRER_POLICY, "no-referrer"),
        (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    ], Html(include_str!("deck_phone.html"))).into_response()
}
#[derive(Deserialize)]
struct Pair {
    code: String,
}
async fn pair(
    State(shared): State<Shared>,
    headers: HeaderMap,
    Json(body): Json<Pair>,
) -> Response {
    let mut state = shared.lock().unwrap();
    if !valid_origin(&headers, &state) {
        return StatusCode::FORBIDDEN.into_response();
    }
    if !state
        .pairing
        .as_ref()
        .is_some_and(|(code, expires)| *expires > Instant::now() && *code == body.code)
    {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    state.pairing = None;
    let session = token();
    state.session = Some((session.clone(), Instant::now() + Duration::from_secs(3600)));
    let cookie =
        format!("onyx_deck={session}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=3600");
    (
        [
            (header::SET_COOKIE, cookie),
            (header::CACHE_CONTROL, "no-store".into()),
        ],
        StatusCode::NO_CONTENT,
    )
        .into_response()
}
async fn keys(State(shared): State<Shared>, headers: HeaderMap) -> Response {
    let state = shared.lock().unwrap();
    if !authenticated(&headers, &state) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    (
        [(header::CACHE_CONTROL, "no-store")],
        Json(json!({ "labels": state.labels })),
    )
        .into_response()
}
#[derive(Deserialize)]
struct Press {
    index: usize,
}
async fn press(
    State(shared): State<Shared>,
    headers: HeaderMap,
    Json(body): Json<Press>,
) -> StatusCode {
    let state = shared.lock().unwrap();
    if !valid_origin(&headers, &state) || !authenticated(&headers, &state) {
        return StatusCode::FORBIDDEN;
    }
    if body.index >= 12 || state.labels[body.index].is_empty() {
        return StatusCode::BAD_REQUEST;
    }
    if state.app.emit("onyx-deck-press", body.index).is_err() {
        return StatusCode::SERVICE_UNAVAILABLE;
    }
    StatusCode::NO_CONTENT
}

/// The listener is loopback-only. A user-managed HTTPS reverse proxy is required for phone access.
#[tauri::command]
pub async fn deck_start_phone(
    app: tauri::AppHandle,
    public_url: String,
    labels: Vec<String>,
) -> Result<Value, String> {
    let origin = origin_from_url(&public_url)?;
    if !labels_valid(&labels) {
        return Err("Invalid deck labels.".into());
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:47839")
        .await
        .map_err(|e| format!("Could not start phone bridge: {e}"))?;
    let code = token();
    let url = format!("{origin}/#pair={code}");
    let qr = QrCode::new(url.as_bytes())
        .map_err(|e| e.to_string())?
        .render::<svg::Color>()
        .min_dimensions(200, 200)
        .build();
    let state = Arc::new(Mutex::new(PhoneState {
        origin,
        pairing: Some((code, Instant::now() + Duration::from_secs(300))),
        session: None,
        labels,
        app,
    }));
    let router = Router::new()
        .route("/", get(home))
        .route("/pair", post(pair))
        .route("/keys", get(keys))
        .route("/press", post(press))
        .layer(DefaultBodyLimit::max(1024))
        .with_state(state.clone());
    let (stop, stopped) = oneshot::channel();
    {
        let mut slot = server().lock().map_err(|_| "Phone bridge unavailable.")?;
        if slot.is_some() {
            return Err("Phone bridge is already running.".into());
        }
        *slot = Some(Server { state, stop });
    }
    tokio::spawn(async move {
        let _ = axum::serve(listener, router)
            .with_graceful_shutdown(async {
                let _ = stopped.await;
            })
            .await;
    });
    Ok(json!({ "url": url, "qr": qr }))
}
#[tauri::command]
pub fn deck_update_phone(labels: Vec<String>) -> Result<(), String> {
    if !labels_valid(&labels) {
        return Err("Invalid deck labels.".into());
    }
    if let Some(server) = server()
        .lock()
        .map_err(|_| "Phone bridge unavailable.")?
        .as_ref()
    {
        server
            .state
            .lock()
            .map_err(|_| "Phone bridge unavailable.")?
            .labels = labels;
    }
    Ok(())
}
#[tauri::command]
pub fn deck_stop_phone() {
    if let Ok(mut slot) = server().lock() {
        if let Some(server) = slot.take() {
            let _ = server.stop.send(());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn phone_origin_requires_https_without_credentials_or_paths() {
        assert_eq!(
            origin_from_url("https://deck.example.com/").unwrap(),
            "https://deck.example.com"
        );
        for url in [
            "http://deck.example.com",
            "https://user@deck.example.com",
            "https://deck.example.com/path",
            "https://deck.example.com/?token=x",
        ] {
            assert!(origin_from_url(url).is_err(), "{url}");
        }
    }

    #[test]
    fn phone_labels_are_bounded() {
        assert!(labels_valid(&vec![String::new(); 12]));
        assert!(!labels_valid(&vec![String::new(); 11]));
        assert!(!labels_valid(&vec!["x".repeat(81); 12]));
    }
}
