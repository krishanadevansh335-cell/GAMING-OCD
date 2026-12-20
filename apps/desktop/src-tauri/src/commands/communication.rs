use futures_util::{SinkExt, StreamExt};
use gcc_communication::{
    ClientEvent, CommunicationClient, Credentials, Profile, ProfileUpdate, ServerEvent,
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
fn status() -> &'static Mutex<String> {
    CONNECTION.get_or_init(|| Mutex::new("disconnected".into()))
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
    credential()?
        .set_password(token)
        .map_err(|e| format!("Could not store session in the OS credential store: {e}"))
}
fn load_token() -> Result<Option<String>, String> {
    match credential()?.get_password() {
        Ok(t) => Ok(Some(t)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!(
            "Could not read session from the OS credential store: {e}"
        )),
    }
}
fn delete_token() -> Result<(), String> {
    match credential()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!(
            "Could not remove session from the OS credential store: {e}"
        )),
    }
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
    password: String,
) -> Result<Profile, String> {
    let response = client()
        .register(&Credentials { username, password })
        .await?;
    save_token(&response.token)?;
    start_socket(app, response.token);
    Ok(response.profile)
}
#[tauri::command]
pub async fn communication_login(
    app: AppHandle,
    username: String,
    password: String,
) -> Result<Profile, String> {
    let response = client().login(&Credentials { username, password }).await?;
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
pub async fn communication_update_profile(display_name: String) -> Result<Profile, String> {
    let token = load_token()?.ok_or_else(|| "Sign in to edit your profile.".to_string())?;
    client()
        .update_profile(&token, &ProfileUpdate { display_name })
        .await
}
#[tauri::command]
pub async fn communication_logout() -> Result<(), String> {
    if let Some(token) = load_token()? {
        // Clear local credentials even if the service is temporarily unreachable.
        let _ = client().logout(&token).await;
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
                                        msg=socket.next()=> match msg { Some(Ok(Message::Text(raw)))=> { if serde_json::from_str::<ServerEvent>(&raw).is_err(){continue;} }, _=>break },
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
