use std::io::{Read, Write};
use std::sync::Mutex;
use tauri_plugin_opener::OpenerExt;

trait Pipe: Read + Write + Send {}
impl<T: Read + Write + Send> Pipe for T {}
static RPC: Mutex<Option<(String, Box<dyn Pipe>)>> = Mutex::new(None);

fn numeric_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 20
        && id.bytes().all(|c| c.is_ascii_digit())
        && id.parse::<u64>().is_ok_and(|n| n > 0)
}

#[tauri::command]
pub fn join_steam_lobby(
    app: tauri::AppHandle,
    app_id: String,
    lobby_id: String,
) -> Result<(), String> {
    if !numeric_id(&app_id) || !numeric_id(&lobby_id) {
        return Err("Invalid Steam lobby.".into());
    }
    app.opener()
        .open_url(
            format!("steam://joinlobby/{app_id}/{lobby_id}"),
            None::<&str>,
        )
        .map_err(|e| e.to_string())
}

fn frame(pipe: &mut dyn Pipe, op: u32, payload: serde_json::Value) -> Result<(), String> {
    let bytes = serde_json::to_vec(&payload).map_err(|e| e.to_string())?;
    pipe.write_all(&op.to_le_bytes())
        .and_then(|_| pipe.write_all(&(bytes.len() as u32).to_le_bytes()))
        .and_then(|_| pipe.write_all(&bytes))
        .and_then(|_| pipe.flush())
        .map_err(|e| e.to_string())?;
    let mut header = [0; 8];
    pipe.read_exact(&mut header).map_err(|e| e.to_string())?;
    let opcode = u32::from_le_bytes(header[..4].try_into().unwrap());
    let len = u32::from_le_bytes(header[4..].try_into().unwrap()) as usize;
    if opcode != 1 || len > 65536 {
        return Err("Discord RPC rejected the request.".into());
    }
    let mut response = vec![0; len];
    pipe.read_exact(&mut response).map_err(|e| e.to_string())?;
    let json: serde_json::Value = serde_json::from_slice(&response).map_err(|e| e.to_string())?;
    if json["evt"] == "ERROR" || json["data"]["code"].is_number() {
        return Err("Discord RPC rejected the request.".into());
    }
    Ok(())
}

fn connect() -> Result<Box<dyn Pipe>, String> {
    for index in 0..10 {
        #[cfg(windows)]
        if let Ok(pipe) = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(format!(r"\\.\pipe\discord-ipc-{index}"))
        {
            return Ok(Box::new(pipe));
        }
        #[cfg(unix)]
        {
            use std::os::unix::net::UnixStream;
            for dir in ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"] {
                if let Some(root) = std::env::var_os(dir) {
                    if let Ok(pipe) = UnixStream::connect(
                        std::path::Path::new(&root).join(format!("discord-ipc-{index}")),
                    ) {
                        let _ = pipe.set_read_timeout(Some(std::time::Duration::from_secs(3)));
                        let _ = pipe.set_write_timeout(Some(std::time::Duration::from_secs(3)));
                        return Ok(Box::new(pipe));
                    }
                }
            }
        }
    }
    Err("Discord desktop RPC is unavailable. Open Discord and retry.".into())
}

#[tauri::command]
pub async fn discord_presence(application_id: String, title: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !numeric_id(&application_id) { return Err("Enter a valid Discord application ID.".into()); }
        let mut rpc = RPC.lock().map_err(|_| "Discord RPC unavailable.".to_string())?;
        if rpc.as_ref().is_some_and(|(id, _)| id != &application_id) { *rpc = None; }
        let result = (|| {
            if rpc.is_none() {
                let mut pipe = connect()?;
                frame(&mut *pipe, 0, serde_json::json!({"v":1,"client_id":application_id}))?;
                *rpc = Some((application_id.clone(), pipe));
            }
            let pipe = &mut *rpc.as_mut().unwrap().1;
            let activity = title.as_ref().map(|t| serde_json::json!({"details": t.chars().take(100).collect::<String>(), "state":"Playing on ONYX Launcher"}));
            frame(pipe, 1, serde_json::json!({"cmd":"SET_ACTIVITY","args":{"pid":std::process::id(),"activity":activity},"nonce":"onyx-presence"}))
        })();
        if result.is_err() || title.is_none() { *rpc = None; }
        result
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rejects_non_numeric_links() {
        assert!(numeric_id("440"));
        for id in ["", "0", "1/evil", "18446744073709551616"] {
            assert!(!numeric_id(id));
        }
    }
}
