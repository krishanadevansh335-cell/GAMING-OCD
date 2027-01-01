use serde::Serialize;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    process::Command,
    time::UNIX_EPOCH,
};
use uuid::Uuid;

#[cfg(windows)]
mod hotkey {
    use std::sync::{mpsc, Mutex};
    use tauri::{AppHandle, Emitter};
    use windows_sys::Win32::{
        System::Threading::GetCurrentThreadId,
        UI::WindowsAndMessaging::{
            GetMessageW, PeekMessageW, PostThreadMessageW, MSG, PM_NOREMOVE, WM_HOTKEY, WM_QUIT,
        },
    };
    static THREAD: Mutex<Option<u32>> = Mutex::new(None);
    #[link(name = "user32")]
    extern "system" {
        fn RegisterHotKey(hwnd: *mut std::ffi::c_void, id: i32, modifiers: u32, key: u32) -> i32;
        fn UnregisterHotKey(hwnd: *mut std::ffi::c_void, id: i32) -> i32;
    }
    pub fn start(app: AppHandle) -> Result<(), String> {
        let mut thread = THREAD.lock().map_err(|e| e.to_string())?;
        if thread.is_some() {
            return Ok(());
        }
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || unsafe {
            const ID: i32 = 0x4F52;
            let mut msg: MSG = std::mem::zeroed();
            PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);
            if RegisterHotKey(std::ptr::null_mut(), ID, 0x4000 | 0x0002 | 0x0004, 0x78) == 0 {
                let _ = tx.send(Err("Ctrl+Shift+F9 is already in use.".to_owned()));
                return;
            }
            if tx.send(Ok(GetCurrentThreadId())).is_ok() {
                while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                    if msg.message == WM_HOTKEY && msg.wParam == ID as usize {
                        let _ = app.emit("onyx-replay-save", ());
                    }
                }
            }
            UnregisterHotKey(std::ptr::null_mut(), ID);
        });
        *thread = Some(rx.recv().map_err(|e| e.to_string())??);
        Ok(())
    }
    pub fn stop() {
        if let Ok(mut thread) = THREAD.lock() {
            if let Some(id) = thread.take() {
                unsafe {
                    PostThreadMessageW(id, WM_QUIT, 0, 0);
                }
            }
        }
    }
}
#[tauri::command]
pub fn replay_hotkey_start(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    {
        hotkey::start(app)
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        Err("Global replay shortcut is unavailable on this platform.".into())
    }
}
#[tauri::command]
pub fn replay_hotkey_stop() {
    #[cfg(windows)]
    hotkey::stop();
}

// Serve only UUID-named replay clips, with bounded byte ranges for WebView playback.
pub fn serve_clip(request: tauri::http::Request<Vec<u8>>) -> tauri::http::Response<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    use tauri::http::Response;
    fn error(status: u16) -> Response<Vec<u8>> {
        Response::builder().status(status).body(Vec::new()).unwrap()
    }
    if request.method() != "GET" && request.method() != "HEAD" {
        return error(405);
    }
    let id = request.uri().path().trim_start_matches('/');
    let Ok(path) = clip_path(id) else {
        return error(404);
    };
    let Ok(mut file) = fs::File::open(path) else {
        return error(404);
    };
    let Ok(meta) = file.metadata() else {
        return error(404);
    };
    let size = meta.len();
    if size == 0 {
        return error(404);
    }
    let range = request.headers().get("range").and_then(|v| v.to_str().ok());
    let (start, end) = match range {
        Some(value) => {
            let Some((a, b)) = value.strip_prefix("bytes=").and_then(|s| s.split_once('-')) else {
                return error(416);
            };
            let Ok(start) = a.parse::<u64>() else {
                return error(416);
            };
            let end = if b.is_empty() {
                size - 1
            } else {
                let Ok(end) = b.parse::<u64>() else {
                    return error(416);
                };
                end.min(size - 1)
            };
            if start >= size || end < start {
                return error(416);
            }
            (start, end.min(start.saturating_add(8 * 1024 * 1024 - 1)))
        }
        None => (0, (size - 1).min(8 * 1024 * 1024 - 1)),
    };
    let length = end - start + 1;
    let mut data = Vec::new();
    if request.method() != "HEAD" {
        if file.seek(SeekFrom::Start(start)).is_err() {
            return error(500);
        }
        if file.take(length).read_to_end(&mut data).is_err() {
            return error(500);
        }
    }
    let partial = range.is_some() || length < size;
    let mut response = Response::builder()
        .status(if partial { 206 } else { 200 })
        .header("Content-Type", "video/webm")
        .header("Accept-Ranges", "bytes")
        .header("Content-Length", length.to_string())
        .header("Access-Control-Allow-Origin", "*");
    if partial {
        response = response.header("Content-Range", format!("bytes {start}-{end}/{size}"));
    }
    response.body(data).unwrap_or_else(|_| error(500))
}

#[tauri::command]
pub fn replay_delete(id: String) -> Result<(), String> {
    let path = clip_path(&id)?;
    fs::remove_file(path).map_err(|e| e.to_string())
}

fn ffmpeg() -> Option<PathBuf> {
    let name = if cfg!(windows) {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    };
    std::env::split_paths(&std::env::var_os("PATH")?)
        .map(|p| p.join(name))
        .find(|p| p.is_file())
}
fn clips_dir() -> Result<PathBuf, String> {
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .ok_or("Home directory unavailable.")?;
    Ok(PathBuf::from(home).join("Videos").join("ONYX Replay"))
}
fn temp_dir(id: &str) -> Result<PathBuf, String> {
    let id = Uuid::parse_str(id).map_err(|_| "Invalid replay ID.")?;
    Ok(std::env::temp_dir()
        .join("onyx-replay")
        .join(id.to_string()))
}
fn clip_path(id: &str) -> Result<PathBuf, String> {
    let id = Uuid::parse_str(id).map_err(|_| "Invalid clip ID.")?;
    Ok(clips_dir()?.join(format!("Clip-{id}.webm")))
}
#[tauri::command]
pub fn replay_status() -> Result<bool, String> {
    Ok(ffmpeg().is_some())
}

#[tauri::command]
pub fn replay_begin() -> Result<String, String> {
    if ffmpeg().is_none() {
        return Err("FFmpeg must be available on PATH to save replay clips.".into());
    }
    let id = Uuid::new_v4().to_string();
    let dir = temp_dir(&id)?;
    fs::create_dir_all(dir.parent().unwrap()).map_err(|e| e.to_string())?;
    fs::create_dir(&dir).map_err(|e| e.to_string())?;
    Ok(id)
}
#[tauri::command]
pub fn replay_append(request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let headers = request.headers();
    let id = headers
        .get("x-replay-id")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing replay ID.")?;
    let index: usize = headers
        .get("x-segment-index")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing segment index.")?
        .parse()
        .map_err(|_| "Invalid segment index.")?;
    if index >= 120 {
        return Err("Too many replay segments.".into());
    }
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected binary segment.".into());
    };
    if bytes.len() > 4 * 1024 * 1024 {
        return Err("Replay chunk too large.".into());
    }
    let path = temp_dir(id)?.join(format!("segment-{index}.webm"));
    let mut file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn replay_cancel(id: String) -> Result<(), String> {
    let dir = temp_dir(&id)?;
    if dir.exists() {
        fs::remove_dir_all(dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}
fn run_ffmpeg(args: &[&std::ffi::OsStr]) -> Result<(), String> {
    let exe = ffmpeg().ok_or("FFmpeg is not available on PATH.")?;
    let mut command = Command::new(exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let output = command.args(args).output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(
            "FFmpeg could not create the clip. Check the capture format and disk space.".into(),
        );
    }
    Ok(())
}
#[tauri::command]
pub async fn replay_finish(id: String, count: usize, offset_ms: u64) -> Result<String, String> {
    if !(1..=120).contains(&count) {
        return Err("Invalid segment count.".into());
    }
    let dir = temp_dir(&id)?;
    tokio::task::spawn_blocking(move || {
        let result = (|| {
            for i in 0..count {
                if !dir.join(format!("segment-{i}.webm")).is_file() {
                    return Err("A replay segment is missing.".into());
                }
            }
            let manifest = dir.join("segments.txt");
            let list = (0..count)
                .map(|i| format!("file 'segment-{i}.webm'\n"))
                .collect::<String>();
            fs::write(&manifest, list).map_err(|e| e.to_string())?;
            fs::create_dir_all(clips_dir()?).map_err(|e| e.to_string())?;
            let clip_id = Uuid::new_v4().to_string();
            let output = clip_path(&clip_id)?;
            let offset = format!("{:.3}", offset_ms as f64 / 1000.0);
            let args: Vec<&std::ffi::OsStr> = vec![
                "-nostdin".as_ref(),
                "-v".as_ref(),
                "error".as_ref(),
                "-n".as_ref(),
                "-f".as_ref(),
                "concat".as_ref(),
                "-safe".as_ref(),
                "1".as_ref(),
                "-i".as_ref(),
                manifest.as_os_str(),
                "-ss".as_ref(),
                offset.as_ref(),
                "-c".as_ref(),
                "copy".as_ref(),
                output.as_os_str(),
            ];
            if let Err(error) = run_ffmpeg(&args) {
                let _ = fs::remove_file(&output);
                return Err(error);
            }
            Ok(clip_id)
        })();
        let _ = fs::remove_dir_all(dir);
        result
    })
    .await
    .map_err(|e| e.to_string())?
}
#[derive(Serialize)]
pub struct ReplayClip {
    id: String,
    bytes: u64,
    created_ms: u128,
}
#[tauri::command]
pub fn replay_list() -> Result<Vec<ReplayClip>, String> {
    let dir = clips_dir()?;
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut clips = vec![];
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Some(id) = name
            .strip_prefix("Clip-")
            .and_then(|s| s.strip_suffix(".webm"))
        else {
            continue;
        };
        if Uuid::parse_str(id).is_err() {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            if !meta.is_file() {
                continue;
            }
            let created_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis())
                .unwrap_or(0);
            clips.push(ReplayClip {
                id: id.into(),
                bytes: meta.len(),
                created_ms,
            });
        }
    }
    clips.sort_by_key(|c| std::cmp::Reverse(c.created_ms));
    Ok(clips)
}
#[tauri::command]
pub async fn replay_trim(id: String, start_ms: u64, end_ms: u64) -> Result<String, String> {
    if end_ms <= start_ms || end_ms - start_ms > 3_600_000 {
        return Err("Choose a valid clip range.".into());
    }
    let input = clip_path(&id)?;
    if !input.is_file() {
        return Err("Clip not found.".into());
    }
    let new_id = Uuid::new_v4().to_string();
    let output = clip_path(&new_id)?;
    tokio::task::spawn_blocking(move || {
        let start = format!("{:.3}", start_ms as f64 / 1000.0);
        let duration = format!("{:.3}", (end_ms - start_ms) as f64 / 1000.0);
        let result = run_ffmpeg(&[
            Path::new("-nostdin").as_os_str(),
            "-v".as_ref(),
            "error".as_ref(),
            "-n".as_ref(),
            "-i".as_ref(),
            input.as_os_str(),
            "-ss".as_ref(),
            start.as_ref(),
            "-t".as_ref(),
            duration.as_ref(),
            "-c".as_ref(),
            "copy".as_ref(),
            output.as_os_str(),
        ]);
        if result.is_err() {
            let _ = fs::remove_file(output);
        }
        result
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(new_id)
}

#[cfg(test)]
mod tests {
    #[test]
    fn clip_and_temp_paths_require_uuid_ids() {
        assert!(super::clip_path("../outside").is_err());
        assert!(super::temp_dir("../../outside").is_err());
        let id = uuid::Uuid::new_v4().to_string();
        assert!(super::clip_path(&id).is_ok());
        assert!(super::temp_dir(&id).is_ok());
    }
}
