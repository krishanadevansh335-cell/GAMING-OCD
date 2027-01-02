//! Explicit, user-initiated control of other OS media sessions.
use serde::Serialize;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalSession {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub status: String,
}

fn validate_action(action: &str) -> Result<(), String> {
    match action {
        "play" | "pause" | "next" | "previous" => Ok(()),
        _ => Err("Unsupported media action.".into()),
    }
}

#[cfg(target_os = "windows")]
mod backend {
    use super::*;
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSessionManager as Manager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};

    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            unsafe {
                RoUninitialize();
            }
        }
    }
    fn enter() -> Result<Apartment, String> {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.map_err(|e| e.to_string())?;
        Ok(Apartment)
    }
    fn manager() -> Result<Manager, String> {
        Manager::RequestAsync()
            .and_then(|op| op.join())
            .map_err(|e| format!("Windows media sessions unavailable: {e}"))
    }
    pub fn list() -> Result<Vec<ExternalSession>, String> {
        let _apartment = enter()?;
        let sessions = manager()?.GetSessions().map_err(|e| e.to_string())?;
        let mut result = Vec::new();
        for i in 0..sessions.Size().map_err(|e| e.to_string())? {
            let Ok(session) = sessions.GetAt(i) else {
                continue;
            };
            let Ok(id) = session.SourceAppUserModelId() else {
                continue;
            };
            let id = id.to_string();
            let properties = session
                .TryGetMediaPropertiesAsync()
                .and_then(|op| op.join())
                .ok();
            let title = properties
                .as_ref()
                .and_then(|p| p.Title().ok())
                .map(|s| s.to_string())
                .unwrap_or_default();
            let artist = properties
                .as_ref()
                .and_then(|p| p.Artist().ok())
                .map(|s| s.to_string())
                .unwrap_or_default();
            let status = match session.GetPlaybackInfo().and_then(|p| p.PlaybackStatus()) {
                Ok(Status::Playing) => "Playing",
                Ok(Status::Paused) => "Paused",
                _ => "Stopped",
            };
            result.push(ExternalSession {
                id,
                title,
                artist,
                status: status.into(),
            });
        }
        Ok(result)
    }
    pub fn control(id: String, action: String) -> Result<bool, String> {
        let _apartment = enter()?;
        let sessions = manager()?.GetSessions().map_err(|e| e.to_string())?;
        for i in 0..sessions.Size().map_err(|e| e.to_string())? {
            let session = sessions.GetAt(i).map_err(|e| e.to_string())?;
            if session
                .SourceAppUserModelId()
                .map_err(|e| e.to_string())?
                .to_string()
                != id
            {
                continue;
            }
            let operation = match action.as_str() {
                "play" => session.TryPlayAsync(),
                "pause" => session.TryPauseAsync(),
                "next" => session.TrySkipNextAsync(),
                "previous" => session.TrySkipPreviousAsync(),
                _ => return Err("Unsupported media action.".into()),
            };
            return operation
                .and_then(|op| op.join())
                .map_err(|e| e.to_string());
        }
        Err("Media session is no longer available.".into())
    }
}

#[cfg(target_os = "linux")]
mod backend {
    use super::*;
    use std::collections::HashMap;
    use zbus::{fdo::DBusProxy, zvariant::OwnedValue, Connection, Proxy};

    fn valid_id(id: &str) -> bool {
        id.starts_with("org.mpris.MediaPlayer2.")
            && id != "org.mpris.MediaPlayer2.onyx"
            && id.len() <= 255
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'_' || b == b'-')
    }
    async fn list_inner() -> zbus::Result<Vec<ExternalSession>> {
        let connection = Connection::session().await?;
        let names = DBusProxy::new(&connection).await?.list_names().await?;
        let mut result = Vec::new();
        for name in names {
            let id = name.to_string();
            if !valid_id(&id) {
                continue;
            }
            let Ok(proxy) = Proxy::new(
                &connection,
                id.as_str(),
                "/org/mpris/MediaPlayer2",
                "org.mpris.MediaPlayer2.Player",
            )
            .await
            else {
                continue;
            };
            let Ok(status) = proxy.get_property::<String>("PlaybackStatus").await else {
                continue;
            };
            let metadata = proxy
                .get_property::<HashMap<String, OwnedValue>>("Metadata")
                .await
                .unwrap_or_default();
            let title = metadata
                .get("xesam:title")
                .and_then(|v| v.try_clone().ok())
                .and_then(|v| String::try_from(v).ok())
                .unwrap_or_default();
            let artist = metadata
                .get("xesam:artist")
                .and_then(|v| v.try_clone().ok())
                .and_then(|v| Vec::<String>::try_from(v).ok())
                .unwrap_or_default()
                .join(", ");
            result.push(ExternalSession {
                id,
                title,
                artist,
                status,
            });
        }
        Ok(result)
    }
    pub async fn list() -> Result<Vec<ExternalSession>, String> {
        tokio::time::timeout(std::time::Duration::from_secs(6), list_inner())
            .await
            .map_err(|_| "Media session discovery timed out.".to_string())?
            .map_err(|e| e.to_string())
    }
    pub async fn control(id: String, action: String) -> Result<bool, String> {
        if !valid_id(&id) {
            return Err("Invalid media session.".into());
        }
        let method = match action.as_str() {
            "play" => "Play",
            "pause" => "Pause",
            "next" => "Next",
            "previous" => "Previous",
            _ => return Err("Unsupported media action.".into()),
        };
        let operation = async {
            let connection = Connection::session().await?;
            let proxy = Proxy::new(
                &connection,
                id.as_str(),
                "/org/mpris/MediaPlayer2",
                "org.mpris.MediaPlayer2.Player",
            )
            .await?;
            let _: () = proxy.call(method, &()).await?;
            Ok::<_, zbus::Error>(true)
        };
        tokio::time::timeout(std::time::Duration::from_secs(6), operation)
            .await
            .map_err(|_| "Media command timed out.".to_string())?
            .map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub async fn music_external_sessions() -> Result<Vec<ExternalSession>, String> {
    #[cfg(target_os = "windows")]
    {
        tauri::async_runtime::spawn_blocking(backend::list)
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(target_os = "linux")]
    {
        backend::list().await
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Err("External media sessions are unavailable on this platform.".into())
    }
}

#[tauri::command]
pub async fn music_external_control(id: String, action: String) -> Result<bool, String> {
    validate_action(&action)?;
    #[cfg(target_os = "windows")]
    {
        tauri::async_runtime::spawn_blocking(move || backend::control(id, action))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(target_os = "linux")]
    {
        backend::control(id, action).await
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        let _ = id;
        Err("External media sessions are unavailable on this platform.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_transport_actions_are_allowed() {
        assert!(validate_action("play").is_ok());
        assert!(validate_action("previous").is_ok());
        assert!(validate_action("OpenUri").is_err());
    }
    #[cfg(target_os = "windows")]
    #[test]
    #[ignore = "Requires Windows global media session access"]
    fn live_windows_session_discovery() {
        let sessions = backend::list().expect("Windows media session discovery");
        println!("Discovered {} media session(s)", sessions.len());
    }
}
