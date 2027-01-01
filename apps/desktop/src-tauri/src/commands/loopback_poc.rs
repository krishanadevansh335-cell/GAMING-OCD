#[cfg(windows)]
mod capture {
    use std::collections::VecDeque;
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    };

    #[derive(Default)]
    struct Buffer {
        bytes: VecDeque<u8>,
        ended: Option<String>,
    }

    struct Session {
        stop: Arc<AtomicBool>,
        buffer: Arc<Mutex<Buffer>>,
    }

    static SESSION: Mutex<Option<Session>> = Mutex::new(None);

    pub fn start(handle: usize) -> Result<(), String> {
        let mut session = SESSION.lock().unwrap();
        if session.is_some() {
            return Err("Audio capture is already active.".into());
        }
        let stop = Arc::new(AtomicBool::new(false));
        let buffer = Arc::new(Mutex::new(Buffer::default()));
        let worker_stop = Arc::clone(&stop);
        let worker_buffer = Arc::clone(&buffer);
        std::thread::Builder::new()
            .name("process-loopback".into())
            .spawn(move || {
                let result = platform_windows::loopback_poc::capture(
                    handle,
                    worker_stop,
                    || {},
                    |packet| {
                        let mut buffer = worker_buffer.lock().unwrap();
                        // Keep at most 160 ms of PCM if the webview falls behind.
                        buffer.bytes.extend(packet);
                        let excess = buffer.bytes.len().saturating_sub(28224);
                        buffer.bytes.drain(..excess);
                    },
                );
                worker_buffer.lock().unwrap().ended = Some(match result {
                    Ok(()) => "The selected window closed or capture ended.".into(),
                    Err(error) => format!("Windows could not capture sound from that app: {error}"),
                });
            })
            .map_err(|e| e.to_string())?;
        *session = Some(Session { stop, buffer });
        Ok(())
    }

    pub fn read() -> Result<Vec<u8>, String> {
        let session = SESSION.lock().unwrap();
        let session = session.as_ref().ok_or("No audio capture is running.")?;
        let mut buffer = session.buffer.lock().unwrap();
        if let Some(error) = &buffer.ended {
            return Err(error.clone());
        }
        Ok(buffer.bytes.drain(..).collect())
    }

    pub fn stop() {
        if let Some(session) = SESSION.lock().unwrap().take() {
            session.stop.store(true, Ordering::Release);
        }
    }
}

fn enabled() -> Result<(), String> {
    if cfg!(windows) {
        Ok(())
    } else {
        Err("The Windows audio capture PoC is disabled.".into())
    }
}

#[tauri::command]
pub fn loopback_start(handle: usize) -> Result<(), String> {
    enabled()?;
    #[cfg(windows)]
    return capture::start(handle);
    #[cfg(not(windows))]
    {
        let _ = handle;
        unreachable!()
    }
}

#[tauri::command]
pub async fn loopback_read() -> Result<tauri::ipc::Response, String> {
    enabled()?;
    #[cfg(windows)]
    return capture::read().map(tauri::ipc::Response::new);
    #[cfg(not(windows))]
    unreachable!()
}

#[tauri::command]
pub fn loopback_stop() -> Result<(), String> {
    enabled()?;
    #[cfg(windows)]
    capture::stop();
    Ok(())
}
