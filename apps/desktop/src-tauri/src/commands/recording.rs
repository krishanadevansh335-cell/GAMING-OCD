use serde::Serialize;
use std::{
    collections::HashMap,
    fs::{self, File},
    io::Write,
    path::PathBuf,
    sync::{Mutex, OnceLock},
};
use uuid::Uuid;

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
    let file = File::create(&path).map_err(|e| e.to_string())?;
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
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary recording data.".into());
    };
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
    let mut files = FILES
        .get_or_init(Default::default)
        .lock()
        .map_err(|e| e.to_string())?;
    if let Some(mut file) = files.remove(&id) {
        file.flush().map_err(|e| e.to_string())?;
    }
    Ok(())
}
