use futures_util::{SinkExt, StreamExt};
use gcc_communication::{
    ClientEvent, CommunicationClient, Credentials, Profile, ProfileUpdate, Registration,
    ServerEvent,
};
use std::sync::{
    atomic::{AtomicU64, Ordering},
    Mutex, OnceLock,
};
use tauri::{AppHandle, Emitter};
use tokio_tungstenite::{connect_async, tungstenite::Message};

const SERVICE: &str = "gaming-ocd-communication";
const ACCOUNT: &str = "active-session";
static CONNECTION: OnceLock<Mutex<String>> = OnceLock::new();
static SOCKET_GENERATION: AtomicU64 = AtomicU64::new(0);
static TEMPORARY_TOKEN: OnceLock<Mutex<Option<String>>> = OnceLock::new();
static STORAGE_WARNING: OnceLock<Mutex<Option<String>>> = OnceLock::new();
fn status() -> &'static Mutex<String> {
    CONNECTION.get_or_init(|| Mutex::new("disconnected".into()))
}
fn temporary_token() -> &'static Mutex<Option<String>> {
    TEMPORARY_TOKEN.get_or_init(|| Mutex::new(None))
}
fn storage_warning() -> &'static Mutex<Option<String>> {
    STORAGE_WARNING.get_or_init(|| Mutex::new(None))
}
fn set_storage_warning(message: Option<String>) {
    if let Ok(mut warning) = storage_warning().lock() {
        *warning = message;
    }
}
fn client() -> Result<CommunicationClient, String> {
    let base = std::env::var("GCC_COMMUNICATION_URL").unwrap_or_else(|_| {
        option_env!("GCC_COMMUNICATION_URL")
            .unwrap_or("http://127.0.0.1:47832")
            .into()
    });
    let url = reqwest::Url::parse(&base).map_err(|_| "Invalid communication service URL.")?;
    let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    if !(url.scheme() == "https" || local && url.scheme() == "http")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Communication service requires HTTPS or loopback HTTP.".into());
    }
    Ok(CommunicationClient::new(base))
}
fn credential() -> Result<keyring::Entry, String> {
    keyring::Entry::new(SERVICE, ACCOUNT)
        .map_err(|e| format!("OS credential store unavailable: {e}"))
}
fn save_token(token: &str) -> Result<(), String> {
    match credential().and_then(|entry| entry.set_password(token).map_err(|e| e.to_string())) {
        Ok(()) => {
            if let Ok(mut cached) = temporary_token().lock() {
                *cached = None;
            }
            set_storage_warning(None);
        }
        Err(error) => {
            if let Ok(mut cached) = temporary_token().lock() {
                *cached = Some(token.to_owned());
            }
            set_storage_warning(Some(format!(
                "The OS credential store is unavailable. You can keep using this session until ONYX LUNCHER closes; you may need to sign in again next time. ({error})"
            )));
        }
    }
    Ok(())
}
fn load_token() -> Result<Option<String>, String> {
    if let Ok(cached) = temporary_token().lock() {
        if cached.is_some() {
            return Ok(cached.clone());
        }
    }
    let result = credential().and_then(|entry| {
        entry.get_password().map_err(|e| match e {
            keyring::Error::NoEntry => "NoEntry".to_owned(),
            other => other.to_string(),
        })
    });
    match result {
        Ok(t) => Ok(Some(t)),
        Err(error) if error == "NoEntry" => Ok(None),
        Err(error) => {
            set_storage_warning(Some(format!(
                "The OS credential store is unavailable. Sign in again to use a temporary session. ({error})"
            )));
            Ok(None)
        }
    }
}

// Only fixed routes on the configured voice service may receive the saved session.
#[tauri::command]
pub async fn online_voice_request(room_id: Option<String>) -> Result<serde_json::Value, String> {
    let session = load_token()?.ok_or_else(|| "Sign in to use online voice.".to_owned())?;
    let voice_base_owned = std::env::var("GCC_VOICE_SERVICE_URL")
        .unwrap_or_else(|_| option_env!("GCC_VOICE_SERVICE_URL").unwrap_or("").into());
    let voice_base = voice_base_owned.trim_end_matches('/');
    let url =
        reqwest::Url::parse(voice_base).map_err(|_| "Online voice service is not configured.")?;
    let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost"));
    if !(url.scheme() == "https" || local && url.scheme() == "http")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Invalid online voice service configuration.".into());
    }
    let endpoint = format!(
        "{voice_base}/{}",
        if room_id.is_some() { "token" } else { "rooms" }
    );
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|_| "Could not initialize voice service.")?;
    let request = if let Some(id) = room_id {
        let id = uuid::Uuid::parse_str(&id).map_err(|_| "Invalid room ID.")?;
        client
            .post(endpoint)
            .json(&serde_json::json!({"roomId": id.to_string()}))
    } else {
        client.get(endpoint)
    };
    let response = request
        .bearer_auth(&session)
        .send()
        .await
        .map_err(|_| "Voice connection failed.".to_owned())?;
    let retry_after = response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok())
        .map(|v| v.min(120))
        .unwrap_or(0);
    match response.status().as_u16() {
        200 => response
            .json()
            .await
            .map_err(|_| "Invalid voice service response.".into()),
        401 => Err("Your session expired. Sign in again.".into()),
        403 | 404 => Err("You do not have access to this voice room.".into()),
        502 | 503 | 504 => Err(format!(
            "Voice temporarily unavailable; retry-after={retry_after}."
        )),
        429 => Err("Too many voice requests. Try again shortly.".into()),
        _ => Err("Online voice service is unavailable.".into()),
    }
}

#[tauri::command]
pub async fn online_squad_action(
    action: String,
    squad_id: Option<String>,
    value: String,
) -> Result<serde_json::Value, String> {
    let session = load_token()?.ok_or_else(|| "Sign in to manage squads.".to_owned())?;
    let configured = std::env::var("GCC_COMMUNICATION_URL")
        .unwrap_or_else(|_| option_env!("GCC_COMMUNICATION_URL").unwrap_or("").into());
    let base = configured.trim_end_matches('/');
    let url =
        reqwest::Url::parse(base).map_err(|_| "Online communication service is not configured.")?;
    let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost"));
    if !(url.scheme() == "https" || local && url.scheme() == "http")
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("Invalid communication service configuration.".into());
    }
    let squad = || {
        squad_id
            .as_deref()
            .and_then(|id| uuid::Uuid::parse_str(id).ok())
            .ok_or("Invalid squad ID.")
    };
    let (path, body) = match action.as_str() {
        "list" => ("/v1/squads".to_owned(), serde_json::Value::Null),
        "create" => ("/v1/squads".to_owned(), serde_json::json!({"name": value})),
        "room" => (
            format!("/v1/squads/{}/rooms", squad()?),
            serde_json::json!({"name": value}),
        ),
        "add" | "remove"
            if (3..=32).contains(&value.len())
                && value
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') =>
        {
            (
                format!("/v1/squads/{}/members/{value}", squad()?),
                serde_json::Value::Null,
            )
        }
        _ => return Err("Invalid squad action.".into()),
    };
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|_| "Could not initialize squad service.")?;
    let request = if action == "list" {
        client.get(format!("{base}{path}"))
    } else if action == "remove" {
        client.delete(format!("{base}{path}"))
    } else {
        client.post(format!("{base}{path}"))
    };
    let response = request
        .bearer_auth(session)
        .json(&body)
        .send()
        .await
        .map_err(|_| "Squad service is unavailable.")?;
    match response.status().as_u16() {
        200 => response
            .json()
            .await
            .map_err(|_| "Invalid squad response.".into()),
        401 => Err("Your session expired. Sign in again.".into()),
        403 => Err("Only the squad owner can manage this squad.".into()),
        404 => Err("Squad or user not found.".into()),
        _ => Err("Squad request failed. Check the name and try again.".into()),
    }
}
fn delete_token() -> Result<(), String> {
    if let Ok(mut cached) = temporary_token().lock() {
        *cached = None;
    }
    match credential().and_then(|entry| entry.delete_credential().map_err(|e| e.to_string())) {
        Ok(()) => set_storage_warning(None),
        Err(error) if error.contains("NoEntry") => set_storage_warning(None),
        Err(error) => set_storage_warning(Some(format!(
            "Could not update the OS credential store. The server session was revoked, but a saved credential may remain until it becomes invalid. ({error})"
        ))),
    }
    Ok(())
}
fn set_status(value: &str) {
    if let Ok(mut s) = status().lock() {
        *s = value.to_owned();
    }
}

#[tauri::command]
pub async fn communication_register(
    app: AppHandle,
    username: String,
    email: String,
    password: String,
) -> Result<Profile, String> {
    let response = client()?
        .register(&Registration {
            username,
            email,
            password,
        })
        .await?;
    save_token(&response.token)?;
    start_socket(app, response.token);
    Ok(response.profile)
}
#[tauri::command]
pub async fn communication_login(
    app: AppHandle,
    email_or_username: String,
    password: String,
) -> Result<Profile, String> {
    let response = client()?
        .login(&Credentials {
            email_or_username,
            password,
        })
        .await?;
    save_token(&response.token)?;
    start_socket(app, response.token);
    Ok(response.profile)
}
#[tauri::command]
pub async fn communication_restore_session(app: AppHandle) -> Result<Option<Profile>, String> {
    let Some(token) = load_token()? else {
        return Ok(None);
    };
    match client()?.profile(&token).await {
        Ok(profile) => {
            start_socket(app, token);
            Ok(Some(profile))
        }
        Err(error) if error.contains("401") || error.contains("Unauthorized") => {
            delete_token()?;
            Ok(None)
        }
        Err(error) => Err(error),
    }
}
#[tauri::command]
pub fn communication_storage_warning() -> Option<String> {
    storage_warning()
        .lock()
        .ok()
        .and_then(|warning| warning.clone())
}
#[tauri::command]
pub async fn communication_update_profile(display_name: String) -> Result<Profile, String> {
    let token = load_token()?.ok_or_else(|| "Sign in to edit your profile.".to_string())?;
    client()?
        .update_profile(&token, &ProfileUpdate { display_name })
        .await
}
#[tauri::command]
pub async fn communication_api_request(
    method: String,
    path: String,
    body: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let token = load_token()?.ok_or_else(|| "Sign in to use online communication.".to_string())?;
    client()?.request_json(&method, &path, &token, body).await
}
#[tauri::command]
pub async fn communication_logout() -> Result<(), String> {
    if let Some(token) = load_token()? {
        match client()?.logout(&token).await {
            Ok(()) => {}
            // A revoked or expired server session is already logged out remotely.
            Err(error) if error.starts_with("HTTP 401") => {}
            // Keep the credential so the user can retry server-side revocation.
            Err(error) => return Err(error),
        }
    }
    delete_token()?;
    SOCKET_GENERATION.fetch_add(1, Ordering::SeqCst);
    set_status("disconnected");
    Ok(())
}
#[tauri::command]
pub fn communication_connection_status() -> String {
    status()
        .lock()
        .map(|s| s.clone())
        .unwrap_or_else(|_| "disconnected".into())
}

fn start_socket(app: AppHandle, token: String) {
    let generation = SOCKET_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    tauri::async_runtime::spawn(async move {
        let Ok(client) = client() else {
            set_status("disconnected");
            return;
        };
        let endpoint = client.websocket_url();
        while SOCKET_GENERATION.load(Ordering::SeqCst) == generation {
            set_status("connecting");
            let _ = app.emit("communication-status", "connecting");
            match connect_async(&endpoint).await {
                Ok((mut socket, _)) => {
                    let auth = serde_json::to_string(&ClientEvent::Authenticate {
                        token: token.clone(),
                    })
                    .unwrap_or_default();
                    if socket.send(Message::Text(auth.into())).await.is_err() {
                        set_status("disconnected");
                    } else if let Some(Ok(Message::Text(reply))) = socket.next().await {
                        match serde_json::from_str::<ServerEvent>(&reply) {
                            Ok(ServerEvent::Authenticated { .. }) => {
                                set_status("connected");
                                let _ = app.emit("communication-status", "connected");
                                let mut heartbeat =
                                    tokio::time::interval(std::time::Duration::from_secs(20));
                                loop {
                                    tokio::select! {
                                        _=heartbeat.tick()=> { let raw=serde_json::to_string(&ClientEvent::Heartbeat).unwrap_or_default(); if socket.send(Message::Text(raw.into())).await.is_err(){break;} },
                                        msg=socket.next()=> match msg { Some(Ok(Message::Text(raw)))=> { if let Ok(event)=serde_json::from_str::<ServerEvent>(&raw) { if !matches!(event, ServerEvent::HeartbeatAck) { let _ = app.emit("communication-event", &event); } } }, _=>break },
                                        _ = async { while SOCKET_GENERATION.load(Ordering::SeqCst) == generation { tokio::time::sleep(std::time::Duration::from_millis(200)).await; } } => break,
                                    }
                                }
                            }
                            _ => {
                                set_status("unauthorized");
                                let _ = app.emit("communication-status", "unauthorized");
                            }
                        }
                    }
                }
                Err(_) => {}
            }
            if SOCKET_GENERATION.load(Ordering::SeqCst) != generation {
                break;
            }
            set_status("reconnecting");
            let _ = app.emit("communication-status", "reconnecting");
            tokio::select! {
                _ = tokio::time::sleep(std::time::Duration::from_secs(3)) => {},
                _ = async { while SOCKET_GENERATION.load(Ordering::SeqCst) == generation { tokio::time::sleep(std::time::Duration::from_millis(200)).await; } } => break,
            }
        }
    });
}
