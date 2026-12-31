use serde::Serialize;
use std::{
    collections::HashMap,
    fs::{self, File},
    io::Write,
    path::PathBuf,
    sync::{Mutex, OnceLock},
};
use uuid::Uuid;

const MAX_CHUNK_BYTES: usize = 64 * 1024 * 1024;
static FILES: OnceLock<Mutex<HashMap<String, File>>> = OnceLock::new();

fn recordings_dir() -> Result<PathBuf, String> {
    let home = std::env::var_os(if cfg!(target_os = "windows") {
        "USERPROFILE"
    } else {
        "HOME"
    })
    .ok_or("Could not locate your home directory.")?;
    Ok(PathBuf::from(home).join("Videos").join("GAMING-OCD"))
}

fn validate_recording_id(id: &str) -> Result<(), String> {
    Uuid::parse_str(id.trim())
        .map(|_| ())
        .map_err(|_| "Invalid recording ID.".to_owned())
}

fn validate_chunk_size(len: usize) -> Result<(), String> {
    if len > MAX_CHUNK_BYTES {
        return Err("Recording chunk exceeds the 64 MiB safety limit.".into());
    }
    Ok(())
}

/// Flushes and closes any open recording files during application shutdown.
pub fn flush_all_recordings() {
    if let Some(lock) = FILES.get() {
        if let Ok(mut files) = lock.lock() {
            for (_, mut file) in files.drain() {
                let _ = file.flush();
            }
        }
    }
}

#[derive(Serialize)]
pub struct RecordingFile {
    id: String,
    path: String,
}

#[tauri::command]
pub fn start_recording_file(extension: String) -> Result<RecordingFile, String> {
    if !matches!(extension.as_str(), "webm" | "mp4") {
        return Err("Unsupported recording format.".into());
    }
    let dir = recordings_dir()?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let id = Uuid::new_v4().to_string();
    let path = dir.join(format!("Recording-{id}.{extension}"));
    let file = File::options()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    FILES
        .get_or_init(Default::default)
        .lock()
        .map_err(|e| e.to_string())?
        .insert(id.clone(), file);
    Ok(RecordingFile {
        id,
        path: path.display().to_string(),
    })
}

#[tauri::command]
pub fn append_recording_file(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let id = request
        .headers()
        .get("x-recording-id")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing recording ID.")?;
    validate_recording_id(id)?;
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary recording data.".into());
    };
    validate_chunk_size(bytes.len())?;
    let mut files = FILES
        .get_or_init(Default::default)
        .lock()
        .map_err(|e| e.to_string())?;
    files
        .get_mut(id)
        .ok_or("Recording file is closed.")?
        .write_all(bytes)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn finish_recording_file(id: String) -> Result<(), String> {
    validate_recording_id(&id)?;
    let mut files = FILES
        .get_or_init(Default::default)
        .lock()
        .map_err(|e| e.to_string())?;
    if let Some(mut file) = files.remove(&id) {
        file.flush().map_err(|e| e.to_string())?;
        file.sync_all()
            .map_err(|e| format!("Could not flush recording to disk: {e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_recording_ids_and_chunk_limits() {
        assert!(validate_recording_id(&Uuid::new_v4().to_string()).is_ok());
        assert!(validate_recording_id("../../etc/passwd").is_err());
        assert!(validate_recording_id("not-a-uuid").is_err());
        assert!(validate_chunk_size(1024).is_ok());
        assert!(validate_chunk_size(MAX_CHUNK_BYTES + 1).is_err());
    }
}
