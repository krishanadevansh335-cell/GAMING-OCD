use base64::{engine::general_purpose::STANDARD, Engine};
use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::process::Command;
use tauri::Manager;
use tokio_tungstenite::{connect_async, tungstenite::Message};

const OBS_KEYRING_SERVICE: &str = "gaming-ocd-obs";
const OBS_KEYRING_ACCOUNT: &str = "websocket-password";

#[derive(serde::Serialize, serde::Deserialize)]
pub struct ObsConnection {
    pub host: String,
    pub port: u16,
}

impl Default for ObsConnection {
    fn default() -> Self {
        Self {
            host: "127.0.0.1".into(),
            port: 4455,
        }
    }
}

#[tauri::command]
pub fn get_obs_connection(app: tauri::AppHandle) -> Result<ObsConnection, String> {
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("obs-connection.json");
    match std::fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes)
            .map_err(|_| "Invalid saved OBS connection settings.".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(ObsConnection::default()),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn save_obs_connection(app: tauri::AppHandle, host: String, port: u16) -> Result<(), String> {
    let host = obs_host(Some(&host))?.to_string();
    validate_obs_port(port)?;
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec(&ObsConnection { host, port }).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("obs-connection.json"), bytes).map_err(|e| e.to_string())
}

fn obs_authentication(password: &str, salt: &str, challenge: &str) -> String {
    let secret = STANDARD.encode(Sha256::digest(format!("{password}{salt}")));
    STANDARD.encode(Sha256::digest(format!("{secret}{challenge}")))
}

fn obs_host(host: Option<&str>) -> Result<std::net::Ipv4Addr, String> {
    let address: std::net::Ipv4Addr = host
        .unwrap_or("127.0.0.1")
        .trim()
        .parse()
        .map_err(|_| "Enter a private IPv4 address or 127.0.0.1.".to_owned())?;
    if !address.is_loopback() && !address.is_private() {
        return Err("OBS connections are limited to private LAN or loopback addresses.".into());
    }
    Ok(address)
}

fn obs_credential(host: Option<&str>, port: u16) -> Result<keyring::Entry, String> {
    let address = obs_host(host)?;
    validate_obs_port(port)?;
    let account = if address == std::net::Ipv4Addr::LOCALHOST && port == 4455 {
        OBS_KEYRING_ACCOUNT.to_owned()
    } else {
        format!("websocket-password@{address}:{port}")
    };
    keyring::Entry::new(OBS_KEYRING_SERVICE, &account)
        .map_err(|e| format!("OS credential store unavailable: {e}"))
}

fn load_saved_obs_password(host: Option<&str>, port: u16) -> Option<String> {
    obs_credential(host, port).ok()?.get_password().ok()
}

/// Store the OBS WebSocket password in the OS credential manager. Never logged or echoed.
#[tauri::command]
pub fn save_obs_password(
    password: String,
    host: Option<String>,
    port: Option<u16>,
) -> Result<(), String> {
    if password.is_empty() {
        return Err("Enter a password before saving.".into());
    }
    obs_credential(host.as_deref(), port.unwrap_or(4455))?
        .set_password(&password)
        .map_err(|e| format!("Could not save OBS password in OS credential store: {e}"))
}

#[tauri::command]
pub fn clear_obs_password(host: Option<String>, port: Option<u16>) -> Result<(), String> {
    match obs_credential(host.as_deref(), port.unwrap_or(4455))?.delete_credential() {
        Ok(()) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Could not remove saved OBS password: {e}")),
    }
}

#[tauri::command]
pub fn has_obs_password(host: Option<String>, port: Option<u16>) -> bool {
    load_saved_obs_password(host.as_deref(), port.unwrap_or(4455)).is_some()
}

fn effective_password(provided: &str, host: Option<&str>, port: u16) -> String {
    if !provided.is_empty() {
        provided.to_owned()
    } else {
        load_saved_obs_password(host, port).unwrap_or_default()
    }
}

fn validate_obs_port(port: u16) -> Result<(), String> {
    if port == 0 {
        return Err("Choose a valid OBS WebSocket port (1–65535).".into());
    }
    Ok(())
}

async fn connect_and_identify(
    host: Option<&str>,
    port: u16,
    password: &str,
) -> Result<
    tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>,
    String,
> {
    let address = obs_host(host)?;
    let (mut socket, _) = connect_async(format!("ws://{address}:{port}"))
        .await
        .map_err(|_| {
            format!("Could not connect to OBS at {address}:{port}. Check the address, firewall and OBS WebSocket settings.")
        })?;
    let hello = socket
        .next()
        .await
        .ok_or("OBS closed the connection before sending Hello.")?
        .map_err(|e| format!("OBS WebSocket read error: {e}"))?;
    let hello: Value = serde_json::from_str(hello.to_text().map_err(|e| e.to_string())?)
        .map_err(|e| format!("Invalid OBS Hello payload: {e}"))?;
    if hello["op"] != 0 {
        return Err("Unexpected OBS greeting (expected obs-websocket v5 Hello).".into());
    }
    let mut identify = json!({"rpcVersion": 1});
    if let Some(auth) = hello["d"].get("authentication") {
        let salt = auth["salt"]
            .as_str()
            .ok_or("Invalid OBS authentication challenge.")?;
        let challenge = auth["challenge"]
            .as_str()
            .ok_or("Invalid OBS authentication challenge.")?;
        if password.is_empty() {
            return Err(
                "OBS requires a WebSocket password. Enter it or save it in OS credential storage."
                    .into(),
            );
        }
        identify["authentication"] = json!(obs_authentication(password, salt, challenge));
    }
    socket
        .send(Message::Text(
            json!({"op": 1, "d": identify}).to_string().into(),
        ))
        .await
        .map_err(|e| format!("Could not send OBS Identify: {e}"))?;
    let identified = socket
        .next()
        .await
        .ok_or("OBS closed the connection. Check the WebSocket password.")?
        .map_err(|e| format!("OBS authentication error: {e}"))?;
    match identified {
        Message::Close(frame) => {
            let detail = frame
                .as_ref()
                .map(|f| f.reason.to_string())
                .unwrap_or_default();
            if detail.to_ascii_lowercase().contains("auth") {
                return Err("OBS authentication failed. Verify the WebSocket password.".into());
            }
            return Err(
                "OBS closed the connection during authentication. Check the password.".into(),
            );
        }
        Message::Text(text) => {
            let identified: Value = serde_json::from_str(&text)
                .map_err(|e| format!("Invalid OBS Identified payload: {e}"))?;
            if identified["op"] != 2 {
                return Err("OBS authentication failed. Verify the WebSocket password.".into());
            }
        }
        _ => return Err("Unexpected OBS authentication response.".into()),
    }
    Ok(socket)
}

async fn send_obs_request(
    socket: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    request_type: &str,
    request_data: Option<Value>,
) -> Result<Value, String> {
    let request_id = format!("gcc-{}", uuid::Uuid::new_v4().simple());
    let mut d = json!({
        "requestType": request_type,
        "requestId": request_id
    });
    if let Some(data) = request_data {
        d["requestData"] = data;
    }
    socket
        .send(Message::Text(json!({"op": 6, "d": d}).to_string().into()))
        .await
        .map_err(|e| format!("Could not send OBS request '{request_type}': {e}"))?;
    while let Some(message) = socket.next().await {
        let message = message.map_err(|e| format!("OBS connection lost: {e}"))?;
        if !message.is_text() {
            continue;
        }
        let response: Value = serde_json::from_str(message.to_text().map_err(|e| e.to_string())?)
            .map_err(|e| format!("Invalid OBS response payload: {e}"))?;
        if response["op"] == 7 && response["d"]["requestId"] == request_id {
            if response["d"]["requestStatus"]["result"] != true {
                let code = response["d"]["requestStatus"]["code"]
                    .as_i64()
                    .unwrap_or(-1);
                let comment = response["d"]["requestStatus"]["comment"]
                    .as_str()
                    .unwrap_or("request rejected");
                return Err(format!(
                    "OBS rejected {request_type} (code {code}): {comment}"
                ));
            }
            return Ok(response["d"]["responseData"].clone());
        }
    }
    Err("OBS closed the connection before responding.".into())
}

async fn run_obs_once(
    host: Option<&str>,
    port: u16,
    password: &str,
    request_type: &str,
    request_data: Option<Value>,
) -> Result<Value, String> {
    let mut socket = connect_and_identify(host, port, password).await?;
    send_obs_request(&mut socket, request_type, request_data).await
}

#[derive(Debug, Serialize)]
pub struct ObsOverview {
    pub connected: bool,
    pub recording_active: bool,
    pub streaming_active: bool,
    pub current_scene: Option<String>,
    pub scenes: Vec<String>,
}

/// Connects once over obs-websocket v5 and returns recording, streaming, and scene state.
#[tauri::command]
pub async fn obs_overview(
    port: u16,
    password: String,
    host: Option<String>,
) -> Result<ObsOverview, String> {
    validate_obs_port(port)?;
    let secret = effective_password(&password, host.as_deref(), port);
    let op = async {
        // Retry once on transient connection errors (read-only query).
        let mut socket = match connect_and_identify(host.as_deref(), port, &secret).await {
            Ok(s) => s,
            Err(first_err)
                if !first_err.to_ascii_lowercase().contains("auth")
                    && !first_err.to_ascii_lowercase().contains("password") =>
            {
                tokio::time::sleep(std::time::Duration::from_millis(300)).await;
                connect_and_identify(host.as_deref(), port, &secret).await?
            }
            Err(e) => return Err(e),
        };
        let record = send_obs_request(&mut socket, "GetRecordStatus", None).await?;
        let stream = send_obs_request(&mut socket, "GetStreamStatus", None).await?;
        let scenes_res = send_obs_request(&mut socket, "GetSceneList", None).await?;
        let current_scene = scenes_res["currentProgramSceneName"]
            .as_str()
            .map(ToOwned::to_owned);
        let scenes = scenes_res["scenes"]
            .as_array()
            .map(|items| {
                items
                    .iter()
                    .filter_map(|item| item["sceneName"].as_str().map(ToOwned::to_owned))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        Ok(ObsOverview {
            connected: true,
            recording_active: record["outputActive"].as_bool().unwrap_or(false),
            streaming_active: stream["outputActive"].as_bool().unwrap_or(false),
            current_scene,
            scenes,
        })
    };
    tokio::time::timeout(std::time::Duration::from_secs(8), op)
        .await
        .map_err(|_| "OBS request timed out.".to_owned())?
}

#[tauri::command]
pub async fn obs_control(
    action: String,
    port: u16,
    password: String,
    scene_name: Option<String>,
    host: Option<String>,
) -> Result<Value, String> {
    let (request, request_data, retryable) = match action.as_str() {
        "status" => ("GetRecordStatus", None, true),
        "start_record" => ("StartRecord", None, false),
        "stop_record" => ("StopRecord", None, false),
        "stream_status" => ("GetStreamStatus", None, true),
        "start_stream" => ("StartStream", None, false),
        "stop_stream" => ("StopStream", None, false),
        "list_scenes" => ("GetSceneList", None, true),
        "set_scene" => {
            let name = scene_name
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
                .ok_or("Select a scene name before switching.")?;
            (
                "SetCurrentProgramScene",
                Some(json!({"sceneName": name})),
                false,
            )
        }
        _ => return Err("Unknown OBS action.".into()),
    };
    validate_obs_port(port)?;
    let secret = effective_password(&password, host.as_deref(), port);

    let operation = async {
        match run_obs_once(
            host.as_deref(),
            port,
            &secret,
            request,
            request_data.clone(),
        )
        .await
        {
            Ok(data) => Ok(data),
            Err(first_err)
                if retryable
                    && !first_err.to_ascii_lowercase().contains("auth")
                    && !first_err.to_ascii_lowercase().contains("password") =>
            {
                tokio::time::sleep(std::time::Duration::from_millis(300)).await;
                run_obs_once(host.as_deref(), port, &secret, request, request_data).await
            }
            Err(err) => Err(err),
        }
    };
    tokio::time::timeout(std::time::Duration::from_secs(8), operation)
        .await
        .map_err(|_| "OBS request timed out.".to_owned())?
}

#[derive(Serialize)]
pub struct ObsStatus {
    available: bool,
    installation: Option<String>,
}

enum ObsInstallation {
    Executable(PathBuf),
    Flatpak,
}

fn find_obs() -> Option<ObsInstallation> {
    #[cfg(target_os = "windows")]
    for variable in ["ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(root) = std::env::var_os(variable) {
            let path = PathBuf::from(root).join("obs-studio/bin/64bit/obs64.exe");
            if path.is_file() {
                return Some(ObsInstallation::Executable(path));
            }
        }
    }
    let executable = if cfg!(target_os = "windows") {
        "obs64.exe"
    } else {
        "obs"
    };
    if let Some(paths) = std::env::var_os("PATH") {
        for directory in std::env::split_paths(&paths) {
            let path = directory.join(executable);
            if path.is_file() {
                return Some(ObsInstallation::Executable(path));
            }
        }
    }
    #[cfg(target_os = "linux")]
    if Command::new("flatpak")
        .args(["info", "com.obsproject.Studio"])
        .output()
        .is_ok_and(|output| output.status.success())
    {
        return Some(ObsInstallation::Flatpak);
    }
    None
}

#[tauri::command]
pub fn get_obs_status() -> ObsStatus {
    let installation = find_obs().map(|obs| match obs {
        ObsInstallation::Executable(path) => path.display().to_string(),
        ObsInstallation::Flatpak => "OBS Studio (Flatpak)".to_owned(),
    });
    ObsStatus {
        available: installation.is_some(),
        installation,
    }
}

#[tauri::command]
pub fn open_obs(mode: String) -> Result<(), String> {
    let args: &[&str] = match mode.as_str() {
        "open" => &[],
        "stream" => &["--startstreaming"],
        "record" => &["--startrecording"],
        _ => return Err("Unknown OBS action.".into()),
    };
    let mut command =
        match find_obs().ok_or("OBS Studio was not found in its default location or PATH.")? {
            ObsInstallation::Executable(path) => {
                let mut command = Command::new(&path);
                if let Some(parent) = path.parent() {
                    command.current_dir(parent);
                }
                command
            }
            ObsInstallation::Flatpak => {
                let mut command = Command::new("flatpak");
                command.args(["run", "com.obsproject.Studio"]);
                command
            }
        };
    command
        .args(args)
        .spawn()
        .map_err(|e| format!("Could not open OBS Studio: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod obs_tests {
    use super::*;

    async fn mock_obs_server(
        expected_password: &'static str,
        reject_auth: bool,
    ) -> (u16, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let handle = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let mut socket = tokio_tungstenite::accept_async(stream).await.unwrap();
            socket
                .send(Message::Text(
                    json!({"op":0,"d":{"authentication":{"salt":"salt","challenge":"challenge"}}})
                        .to_string()
                        .into(),
                ))
                .await
                .unwrap();
            let identify: Value =
                serde_json::from_str(socket.next().await.unwrap().unwrap().to_text().unwrap())
                    .unwrap();
            let expected = obs_authentication(expected_password, "salt", "challenge");
            if reject_auth || identify["d"]["authentication"] != expected {
                let _ = socket
                    .send(Message::Close(Some(
                        tokio_tungstenite::tungstenite::protocol::CloseFrame {
                            code: tokio_tungstenite::tungstenite::protocol::frame::coding::CloseCode::Library(4009),
                            reason: "Authentication failed.".into(),
                        },
                    )))
                    .await;
                return;
            }
            socket
                .send(Message::Text(
                    json!({"op":2,"d":{"negotiatedRpcVersion":1}})
                        .to_string()
                        .into(),
                ))
                .await
                .unwrap();
            while let Some(Ok(Message::Text(text))) = socket.next().await {
                let req: Value = serde_json::from_str(&text).unwrap();
                let id = req["d"]["requestId"].as_str().unwrap().to_owned();
                let rtype = req["d"]["requestType"].as_str().unwrap();
                let response_data = match rtype {
                    "GetRecordStatus" => json!({"outputActive": false}),
                    "GetStreamStatus" => json!({"outputActive": true}),
                    "GetSceneList" => json!({
                        "currentProgramSceneName": "Game",
                        "scenes": [{"sceneName": "Game"}, {"sceneName": "BRB"}]
                    }),
                    "SetCurrentProgramScene" => {
                        assert_eq!(req["d"]["requestData"]["sceneName"], "BRB");
                        json!({})
                    }
                    "StartRecord" | "StopRecord" | "StartStream" | "StopStream" => json!({}),
                    _ => {
                        socket
                            .send(Message::Text(
                                json!({"op":7,"d":{"requestId":id,"requestStatus":{"result":false,"code":204,"comment":"unknown"}}})
                                    .to_string()
                                    .into(),
                            ))
                            .await
                            .unwrap();
                        continue;
                    }
                };
                socket
                    .send(Message::Text(
                        json!({"op":7,"d":{"requestId":id,"requestStatus":{"result":true,"code":100},"responseData":response_data}})
                            .to_string()
                            .into(),
                    ))
                    .await
                    .unwrap();
            }
        });
        (port, handle)
    }

    #[tokio::test]
    async fn authenticated_record_status_round_trip() {
        let (port, server) = mock_obs_server("password", false).await;
        let result = obs_control("status".into(), port, "password".into(), None, None)
            .await
            .unwrap();
        assert_eq!(result["outputActive"], false);
        server.abort();
    }

    #[tokio::test]
    async fn recording_and_stream_controls_complete_authenticated_round_trips() {
        for action in ["start_record", "stop_record", "start_stream", "stop_stream"] {
            let (port, server) = mock_obs_server("password", false).await;
            assert!(
                obs_control(action.into(), port, "password".into(), None, None)
                    .await
                    .is_ok()
            );
            server.abort();
        }
    }

    #[tokio::test]
    async fn overview_returns_status_and_scenes() {
        let (port, server) = mock_obs_server("s3cr3t", false).await;
        let overview = obs_overview(port, "s3cr3t".into(), None).await.unwrap();
        assert!(overview.connected);
        assert!(!overview.recording_active);
        assert!(overview.streaming_active);
        assert_eq!(overview.current_scene.as_deref(), Some("Game"));
        assert_eq!(overview.scenes, vec!["Game", "BRB"]);
        server.abort();
    }

    #[tokio::test]
    async fn set_scene_validates_and_switches() {
        let (port, server) = mock_obs_server("s3cr3t", false).await;
        let err = obs_control(
            "set_scene".into(),
            port,
            "s3cr3t".into(),
            Some("   ".into()),
            None,
        )
        .await
        .unwrap_err();
        assert!(err.contains("Select a scene"));
        obs_control(
            "set_scene".into(),
            port,
            "s3cr3t".into(),
            Some("BRB".into()),
            None,
        )
        .await
        .unwrap();
        server.abort();
    }

    #[tokio::test]
    async fn wrong_password_fails_without_leaking_secret() {
        let (port, server) = mock_obs_server("correct-pass", true).await;
        let err = obs_control(
            "status".into(),
            port,
            "wrong-secret-value".into(),
            None,
            None,
        )
        .await
        .unwrap_err();
        assert!(err.to_ascii_lowercase().contains("auth"));
        assert!(!err.contains("wrong-secret-value"));
        server.abort();
    }

    #[test]
    fn obs_host_allows_only_loopback_and_private_lan_ipv4() {
        assert!(obs_host(None).is_ok());
        assert!(obs_host(Some("127.0.0.1")).is_ok());
        assert!(obs_host(Some("192.168.1.25")).is_ok());
        assert!(obs_host(Some("10.0.0.5")).is_ok());
        assert!(obs_host(Some("172.16.0.10")).is_ok());
        assert!(obs_host(Some("8.8.8.8")).is_err());
        assert!(obs_host(Some("169.254.169.254")).is_err());
        assert!(obs_host(Some("example.com")).is_err());
    }
}
