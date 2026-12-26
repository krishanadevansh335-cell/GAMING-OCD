use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HudConfig {
    pub corner: String,
    pub scale: u8,
    pub opacity: u8,
    pub click_through: bool,
    pub shortcut: String,
}

impl Default for HudConfig {
    fn default() -> Self {
        Self {
            corner: "top-right".into(),
            scale: 100,
            opacity: 90,
            click_through: true,
            shortcut: "Ctrl+Shift+F10".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HudVoiceParticipant {
    pub id: String,
    pub name: String,
    pub speaking: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct HudVoiceState {
    pub connected: bool,
    pub muted: bool,
    pub deafened: bool,
    pub participants: Vec<HudVoiceParticipant>,
    pub speaking_supported: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct HudStatus {
    pub open: bool,
    pub config: HudConfig,
    pub shortcut_supported: bool,
    pub shortcut_registered: bool,
    pub shortcut_note: String,
    pub platform_note: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedShortcut {
    pub modifiers: u32,
    pub vk: u32,
}

pub fn validate_hud_config(cfg: &HudConfig) -> Result<(), String> {
    if !matches!(
        cfg.corner.as_str(),
        "top-left" | "top-right" | "bottom-left" | "bottom-right"
    ) {
        return Err(
            "HUD position must be top-left, top-right, bottom-left, or bottom-right.".into(),
        );
    }
    if !(75..=150).contains(&cfg.scale) {
        return Err("HUD size must be between 75% and 150%.".into());
    }
    if !(30..=100).contains(&cfg.opacity) {
        return Err("HUD opacity must be between 30% and 100%.".into());
    }
    if !cfg.shortcut.trim().is_empty() {
        parse_shortcut(&cfg.shortcut)?;
    }
    Ok(())
}

/// Parses a shortcut like `Ctrl+Shift+F10` into Win32 modifier flags and virtual key code.
pub fn parse_shortcut(input: &str) -> Result<ParsedShortcut, String> {
    const MOD_ALT: u32 = 0x0001;
    const MOD_CONTROL: u32 = 0x0002;
    const MOD_SHIFT: u32 = 0x0004;
    const MOD_NOREPEAT: u32 = 0x4000;

    let parts: Vec<&str> = input
        .split('+')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .collect();
    if parts.is_empty() {
        return Err("Shortcut cannot be empty.".into());
    }

    let mut modifiers = MOD_NOREPEAT;
    let mut vk: Option<u32> = None;

    for part in parts {
        match part.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => modifiers |= MOD_CONTROL,
            "alt" => modifiers |= MOD_ALT,
            "shift" => modifiers |= MOD_SHIFT,
            key => {
                if vk.is_some() {
                    return Err(format!(
                        "Shortcut may only contain one main key (got '{part}')."
                    ));
                }
                let code = if let Some(rest) = key.strip_prefix('f') {
                    let n = rest
                        .parse::<u32>()
                        .map_err(|_| format!("Invalid function key '{part}'."))?;
                    if !(1..=12).contains(&n) {
                        return Err(format!("Function key '{part}' must be F1–F12."));
                    }
                    0x70 + (n - 1)
                } else if key.len() == 1 {
                    let Some(first) = key.chars().next() else {
                        return Err(format!("Unsupported shortcut key '{part}'."));
                    };
                    let ch = first.to_ascii_uppercase();
                    if ch.is_ascii_alphanumeric() {
                        ch as u32
                    } else {
                        return Err(format!("Unsupported shortcut key '{part}'."));
                    }
                } else {
                    return Err(format!(
                        "Unsupported shortcut key '{part}'. Use Ctrl/Alt/Shift + F1–F12, A–Z, or 0–9."
                    ));
                };
                vk = Some(code);
            }
        }
    }

    let vk = vk.ok_or("Shortcut must include a main key (e.g. F10).")?;
    if modifiers == MOD_NOREPEAT {
        return Err(
            "Include at least one modifier (Ctrl, Alt, or Shift) for a global hotkey.".into(),
        );
    }
    Ok(ParsedShortcut { modifiers, vk })
}

fn config_path() -> PathBuf {
    #[cfg(target_os = "windows")]
    if let Some(base) = std::env::var_os("LOCALAPPDATA") {
        return PathBuf::from(base)
            .join("gaming-ocd")
            .join("hud_config.json");
    }
    #[cfg(not(target_os = "windows"))]
    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home)
            .join(".config")
            .join("gaming-ocd")
            .join("hud_config.json");
    }
    std::env::temp_dir()
        .join("gaming-ocd")
        .join("hud_config.json")
}

fn load_config() -> HudConfig {
    let raw = fs::read_to_string(config_path()).ok();
    raw.and_then(|s| serde_json::from_str::<HudConfig>(&s).ok())
        .filter(|c| validate_hud_config(c).is_ok())
        .unwrap_or_default()
}

fn save_config(cfg: &HudConfig) -> Result<(), String> {
    let path = config_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    let data = serde_json::to_vec_pretty(cfg).map_err(|e| e.to_string())?;
    let mut f = File::create(&tmp).map_err(|e| e.to_string())?;
    f.write_all(&data).map_err(|e| e.to_string())?;
    f.sync_all().map_err(|e| e.to_string())?;
    drop(f);
    fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

static HUD_VOICE: OnceLock<Mutex<HudVoiceState>> = OnceLock::new();
fn voice_state() -> &'static Mutex<HudVoiceState> {
    HUD_VOICE.get_or_init(|| Mutex::new(HudVoiceState::default()))
}

static HOTKEY_THREAD_ID: OnceLock<Mutex<Option<u32>>> = OnceLock::new();
#[cfg(target_os = "windows")]
static HOTKEY_WORKER: OnceLock<Mutex<Option<std::thread::JoinHandle<()>>>> = OnceLock::new();
static HOTKEY_ERROR: OnceLock<Mutex<Option<String>>> = OnceLock::new();
fn hotkey_error() -> &'static Mutex<Option<String>> {
    HOTKEY_ERROR.get_or_init(|| Mutex::new(None))
}

/// Restore the saved shortcut on startup without preventing the app from opening.
pub fn initialize_shortcut(app: AppHandle) {
    let result = register_global_shortcut(app, &load_config().shortcut);
    if let Ok(mut error) = hotkey_error().lock() {
        *error = result.err();
    }
}
fn hotkey_thread_id() -> &'static Mutex<Option<u32>> {
    HOTKEY_THREAD_ID.get_or_init(|| Mutex::new(None))
}

#[cfg(target_os = "windows")]
fn stop_hotkey_thread() -> bool {
    use windows_sys::Win32::UI::WindowsAndMessaging::{PostThreadMessageW, WM_QUIT};
    if let Ok(mut guard) = hotkey_thread_id().lock() {
        if let Some(tid) = guard.take() {
            unsafe {
                PostThreadMessageW(tid, WM_QUIT, 0, 0);
            }
        }
    }
    if let Ok(mut worker) = HOTKEY_WORKER.get_or_init(|| Mutex::new(None)).lock() {
        // Never block the UI thread waiting for a window operation in the worker.
        for _ in 0..20 {
            if worker.as_ref().is_none_or(|thread| thread.is_finished()) {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        if worker.as_ref().is_some_and(|thread| !thread.is_finished()) {
            return false;
        }
        if let Some(thread) = worker.take() {
            let _ = thread.join();
        }
    }
    true
}

#[cfg(target_os = "windows")]
fn register_global_shortcut(app: AppHandle, shortcut: &str) -> Result<bool, String> {
    if !stop_hotkey_thread() {
        return Err("The previous HUD shortcut is still stopping. Try again.".into());
    }
    if shortcut.trim().is_empty() {
        return Ok(false);
    }
    let parsed = parse_shortcut(shortcut)?;
    let (tx, rx) = std::sync::mpsc::channel::<Result<u32, String>>();
    let worker = std::thread::spawn(move || {
        use windows_sys::Win32::System::Threading::GetCurrentThreadId;
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetMessageW, PeekMessageW, MSG, PM_NOREMOVE, WM_HOTKEY,
        };
        #[link(name = "user32")]
        extern "system" {
            fn RegisterHotKey(
                hwnd: *mut std::ffi::c_void,
                id: i32,
                fs_modifiers: u32,
                vk: u32,
            ) -> i32;
            fn UnregisterHotKey(hwnd: *mut std::ffi::c_void, id: i32) -> i32;
        }
        const HOTKEY_ID: i32 = 0x4743;
        unsafe {
            let tid = GetCurrentThreadId();
            let mut msg: MSG = std::mem::zeroed();
            PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);
            if RegisterHotKey(std::ptr::null_mut(), HOTKEY_ID, parsed.modifiers, parsed.vk) == 0 {
                let err = std::io::Error::last_os_error();
                let _ = tx.send(Err(format!(
                    "Could not register global shortcut (it may already be in use): {err}"
                )));
                return;
            }
            if tx.send(Ok(tid)).is_err() {
                UnregisterHotKey(std::ptr::null_mut(), HOTKEY_ID);
                return;
            }
            while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                if msg.message == WM_HOTKEY && msg.wParam == HOTKEY_ID as usize {
                    let cfg = load_config();
                    let _ = toggle_with_config(&app, &cfg);
                }
            }
            UnregisterHotKey(std::ptr::null_mut(), HOTKEY_ID);
        }
    });

    match rx.recv_timeout(std::time::Duration::from_secs(2)) {
        Ok(Ok(tid)) => {
            if let Ok(mut guard) = hotkey_thread_id().lock() {
                *guard = Some(tid);
            }
            if let Ok(mut guard) = HOTKEY_WORKER.get_or_init(|| Mutex::new(None)).lock() {
                *guard = Some(worker);
            }
            Ok(true)
        }
        Ok(Err(e)) => Err(e),
        Err(_) => Err("Timed out registering global HUD shortcut.".into()),
    }
}

#[cfg(not(target_os = "windows"))]
fn stop_hotkey_thread() -> bool {
    true
}

#[cfg(not(target_os = "windows"))]
fn register_global_shortcut(_app: AppHandle, _shortcut: &str) -> Result<bool, String> {
    Ok(false)
}

pub fn cleanup_hud() {
    stop_hotkey_thread();
}

fn position_window(window: &tauri::WebviewWindow, corner: &str) -> Result<(), String> {
    if let Some(monitor) = window.current_monitor().map_err(|e| e.to_string())? {
        let size = monitor.size();
        let origin = monitor.position();
        let hud = window.outer_size().map_err(|e| e.to_string())?;
        let margin = 20_i32;
        let x = if corner.ends_with("right") {
            size.width as i32 - hud.width as i32 - margin
        } else {
            margin
        };
        let y = if corner.starts_with("bottom") {
            size.height as i32 - hud.height as i32 - margin
        } else {
            margin
        };
        window
            .set_position(tauri::PhysicalPosition::new(origin.x + x, origin.y + y))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn toggle_with_config(app: &AppHandle, cfg: &HudConfig) -> Result<bool, String> {
    if let Some(window) = app.get_webview_window("performance-hud") {
        window.close().map_err(|e| e.to_string())?;
        return Ok(false);
    }
    validate_hud_config(cfg)?;
    let url = format!(
        "index.html?hud=1&scale={}&opacity={}&interactive={}",
        cfg.scale,
        cfg.opacity,
        if cfg.click_through { 0 } else { 1 }
    );
    let window = WebviewWindowBuilder::new(app, "performance-hud", WebviewUrl::App(url.into()))
        .title("GCC Performance HUD")
        .inner_size(
            300.0 * cfg.scale as f64 / 100.0,
            210.0 * cfg.scale as f64 / 100.0,
        )
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .resizable(false)
        .build()
        .map_err(|e| e.to_string())?;
    window
        .set_ignore_cursor_events(cfg.click_through)
        .map_err(|e| e.to_string())?;
    position_window(&window, &cfg.corner)?;
    Ok(true)
}

#[tauri::command]
pub fn is_performance_hud_open(app: AppHandle) -> bool {
    app.get_webview_window("performance-hud").is_some()
}

#[tauri::command]
pub fn get_hud_status(app: AppHandle) -> HudStatus {
    let config = load_config();
    let shortcut_registered = hotkey_thread_id()
        .lock()
        .map(|g| g.is_some())
        .unwrap_or(false);
    let shortcut_supported = cfg!(target_os = "windows");
    let shortcut_note = if shortcut_supported {
        if shortcut_registered {
            format!("Global toggle shortcut '{}' active.", config.shortcut)
        } else {
            hotkey_error()
                .lock()
                .ok()
                .and_then(|error| error.clone())
                .unwrap_or_else(|| "No global toggle shortcut is registered.".into())
        }
    } else {
        "Global OS hotkeys are not implemented on Linux/Bazzite yet.".into()
    };
    let platform_note =
        "Separate transparent desktop window (no DLL injection or game hooks). Works with borderless and windowed games; exclusive fullscreen may hide desktop overlays.".into();
    HudStatus {
        open: app.get_webview_window("performance-hud").is_some(),
        config,
        shortcut_supported,
        shortcut_registered,
        shortcut_note,
        platform_note,
    }
}

#[tauri::command]
pub fn update_hud_config(app: AppHandle, config: HudConfig) -> Result<HudStatus, String> {
    validate_hud_config(&config)?;
    save_config(&config)?;
    if let Some(window) = app.get_webview_window("performance-hud") {
        window
            .set_ignore_cursor_events(config.click_through)
            .map_err(|e| e.to_string())?;
        let _ = window.set_size(tauri::LogicalSize::new(
            300.0 * config.scale as f64 / 100.0,
            210.0 * config.scale as f64 / 100.0,
        ));
        let _ = position_window(&window, &config.corner);
        let _ = window.emit("hud-config-updated", &config);
    }
    let registration = register_global_shortcut(app.clone(), &config.shortcut);
    if let Ok(mut error) = hotkey_error().lock() {
        *error = registration.as_ref().err().cloned();
    }
    registration?;
    Ok(get_hud_status(app))
}

#[tauri::command]
pub fn set_hud_click_through(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let mut cfg = load_config();
    cfg.click_through = enabled;
    save_config(&cfg)?;
    if let Some(window) = app.get_webview_window("performance-hud") {
        window
            .set_ignore_cursor_events(enabled)
            .map_err(|e| e.to_string())?;
        let _ = window.emit("hud-config-updated", &cfg);
    }
    Ok(enabled)
}

#[tauri::command]
pub fn toggle_performance_hud(
    app: AppHandle,
    corner: String,
    scale: u8,
    opacity: Option<u8>,
    click_through: Option<bool>,
) -> Result<bool, String> {
    let mut cfg = load_config();
    cfg.corner = corner;
    cfg.scale = scale;
    if let Some(o) = opacity {
        cfg.opacity = o;
    }
    if let Some(ct) = click_through {
        cfg.click_through = ct;
    }
    validate_hud_config(&cfg)?;
    save_config(&cfg)?;
    toggle_with_config(&app, &cfg)
}

#[tauri::command]
pub fn sync_hud_voice_state(app: AppHandle, state: HudVoiceState) -> Result<(), String> {
    if let Ok(mut guard) = voice_state().lock() {
        *guard = state.clone();
    }
    let _ = app.emit_to("performance-hud", "hud-voice-state", &state);
    Ok(())
}

#[tauri::command]
pub fn get_hud_voice_state() -> HudVoiceState {
    voice_state().lock().map(|g| g.clone()).unwrap_or_default()
}

#[tauri::command]
pub fn send_hud_voice_action(app: AppHandle, action: String) -> Result<(), String> {
    if !matches!(action.as_str(), "toggle_mute" | "toggle_deafen") {
        return Err("Unsupported HUD voice action.".into());
    }
    let _ = app.emit_to("main", "hud-voice-action", action);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_hud_config_bounds() {
        let mut cfg = HudConfig::default();
        assert!(validate_hud_config(&cfg).is_ok());

        cfg.corner = "center".into();
        assert!(validate_hud_config(&cfg).is_err());

        cfg.corner = "top-left".into();
        cfg.scale = 50;
        assert!(validate_hud_config(&cfg).is_err());

        cfg.scale = 100;
        cfg.opacity = 10;
        assert!(validate_hud_config(&cfg).is_err());
    }

    #[test]
    fn parses_valid_and_invalid_shortcuts() {
        let parsed = parse_shortcut("Ctrl+Shift+F10").unwrap();
        assert_eq!(parsed.vk, 0x70 + 9);
        assert!(parse_shortcut("Alt+G").is_ok());
        assert!(parse_shortcut("F10").is_err(), "requires modifier");
        assert!(parse_shortcut("Ctrl+F13").is_err());
        assert!(parse_shortcut("Ctrl+A+B").is_err());
    }
}
