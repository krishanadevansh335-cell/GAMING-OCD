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
fn client() -> CommunicationClient {
    CommunicationClient::new(
        std::env::var("GCC_COMMUNICATION_URL").unwrap_or_else(|_| "http://127.0.0.1:47832".into()),
    )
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
                "The OS credential store is unavailable. You can keep using this session until GAMING-OCD closes; you may need to sign in again next time. ({error})"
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
    let response = client()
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
    let response = client()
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
    match client().profile(&token).await {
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
    client()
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
    client().request_json(&method, &path, &token, body).await
}
#[tauri::command]
pub async fn communication_logout() -> Result<(), String> {
    if let Some(token) = load_token()? {
        match client().logout(&token).await {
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
        let endpoint = client().websocket_url();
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
