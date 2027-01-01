use tauri::AppHandle;

#[derive(serde::Deserialize)]
pub struct Shortcut {
    key: i32,
    ctrl: bool,
    alt: bool,
    shift: bool,
}

#[cfg(windows)]
static WATCH: std::sync::Mutex<Option<u32>> = std::sync::Mutex::new(None);

#[tauri::command]
pub fn watch_push_to_talk(app: AppHandle, id: u32, shortcut: Shortcut) -> Result<(), String> {
    let Shortcut {
        key,
        ctrl,
        alt,
        shift,
    } = shortcut;
    if !matches!(key, 0x20 | 0x30..=0x39 | 0x41..=0x5A | 0x60..=0x69 | 0x70..=0x87) {
        return Err("Choose a letter, number, space, or function key.".into());
    }
    #[cfg(windows)]
    {
        use platform_windows::key_is_down;
        use tauri::Emitter;

        #[derive(Clone, serde::Serialize)]
        struct State {
            id: u32,
            down: bool,
        }

        let mut watch = WATCH.lock().map_err(|_| "Keyboard watcher unavailable.")?;
        *watch = Some(id);
        if let Err(error) = std::thread::Builder::new()
            .name("push-to-talk".into())
            .spawn(move || {
                let mut armed = false;
                let mut down = false;
                loop {
                    let Ok(watch) = WATCH.lock() else { return };
                    if *watch != Some(id) {
                        return;
                    }
                    let main_key = key_is_down(key);
                    if !main_key {
                        armed = true;
                    }
                    let next = armed
                        && main_key
                        && key_is_down(0x11) == ctrl
                        && key_is_down(0x12) == alt
                        && key_is_down(0x10) == shift
                        && !key_is_down(0x5B)
                        && !key_is_down(0x5C);
                    if down != next {
                        if app
                            .emit_to("main", "push-to-talk-state", State { id, down: next })
                            .is_err()
                        {
                            return;
                        }
                        down = next;
                    }
                    drop(watch);
                    std::thread::sleep(std::time::Duration::from_millis(14));
                }
            })
        {
            *watch = None;
            return Err(error.to_string());
        }
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (app, id, ctrl, alt, shift);
        Err("Global push-to-talk is available on Windows.".into())
    }
}

#[tauri::command]
pub fn stop_push_to_talk(id: u32) {
    #[cfg(windows)]
    if let Ok(mut watch) = WATCH.lock() {
        if *watch == Some(id) {
            *watch = None;
        }
    }
    #[cfg(not(windows))]
    let _ = id;
}
