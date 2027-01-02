//! Lazy native playback core for ONYX Music Engine.
//!
//! Architecture notes:
//! - Single dedicated worker thread (`onyx-music`), lazily spawned on first play.
//! - Zero threads / zero audio device handles allocated when disabled or idle.
//! - Fixed 64 KiB `BufReader` progressive decoding via `rodio` + `symphonia-all`.
//! - Windows MMCSS (`avrt.dll` "Pro Audio") guard active strictly during playback,
//!   inspired by Mystify (`825476b`, MIT) and independently implemented.
//! - Strictly bounded 2 MiB in-memory LRU artwork cache to prevent unbounded growth.
//! - Explicit output device handling: errors cleanly if a selected device disappears.
//! - Provider capability registry declaring honest support status for every source.

use lofty::prelude::AudioFile;
use rodio::cpal::traits::{DeviceTrait, HostTrait};
use rodio::{Decoder, OutputStream, Sink};
use serde::Serialize;
use std::collections::VecDeque;
use std::io::BufReader;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Mutex, OnceLock};
use std::time::Duration;
use tauri::Emitter;

/// Fixed progressive file-read buffer (64 KiB). Never loads whole tracks into RAM.
pub const READ_BUFFER_BYTES: usize = 64 * 1024;

/// Hard upper bound for in-memory artwork cache (2 MiB).
pub const ARTWORK_CACHE_LIMIT_BYTES: usize = 2 * 1024 * 1024;

/// Progress event cadence: 500 ms normally, 1000 ms in Gaming Performance Mode.
const NORMAL_TICK_MS: u64 = 500;
const GAMING_TICK_MS: u64 = 1000;

static GAMING_MODE: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "windows")]
mod mmcss {
    use std::ffi::c_void;

    #[link(name = "avrt")]
    extern "system" {
        fn AvSetMmThreadCharacteristicsW(
            task_name: *const u16,
            task_index: *mut u32,
        ) -> *mut c_void;
        fn AvRevertMmThreadCharacteristics(handle: *mut c_void) -> i32;
    }

    // UTF-16 "Pro Audio\0"
    const PRO_AUDIO: [u16; 10] = [
        b'P' as u16,
        b'r' as u16,
        b'o' as u16,
        b' ' as u16,
        b'A' as u16,
        b'u' as u16,
        b'd' as u16,
        b'i' as u16,
        b'o' as u16,
        0,
    ];

    pub struct Guard(*mut c_void);

    impl Guard {
        pub fn enter() -> Option<Self> {
            let mut index: u32 = 0;
            // SAFETY: PRO_AUDIO is a valid NUL-terminated UTF-16 string and index is a valid mut pointer.
            let handle = unsafe { AvSetMmThreadCharacteristicsW(PRO_AUDIO.as_ptr(), &mut index) };
            if handle.is_null() {
                None
            } else {
                Some(Self(handle))
            }
        }
    }

    impl Drop for Guard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: handle was returned non-null by AvSetMmThreadCharacteristicsW.
                unsafe {
                    let _ = AvRevertMmThreadCharacteristics(self.0);
                }
            }
        }
    }
}

/// Strictly bounded in-memory LRU cache for encoded artwork bytes/data URLs.
pub struct ArtworkLruCache {
    limit_bytes: usize,
    used_bytes: usize,
    entries: VecDeque<(String, String)>,
}

impl ArtworkLruCache {
    pub fn new(limit_bytes: usize) -> Self {
        Self {
            limit_bytes,
            used_bytes: 0,
            entries: VecDeque::new(),
        }
    }

    pub fn used_bytes(&self) -> usize {
        self.used_bytes
    }

    pub fn get(&mut self, key: &str) -> Option<String> {
        let pos = self.entries.iter().position(|(k, _)| k == key)?;
        let entry = self.entries.remove(pos)?;
        let value = entry.1.clone();
        self.entries.push_back(entry);
        Some(value)
    }

    pub fn insert(&mut self, key: String, value: String) {
        let size = value.len();
        if size > self.limit_bytes {
            return;
        }
        if let Some(pos) = self.entries.iter().position(|(k, _)| k == &key) {
            if let Some((_, old)) = self.entries.remove(pos) {
                self.used_bytes = self.used_bytes.saturating_sub(old.len());
            }
        }
        while self.used_bytes + size > self.limit_bytes {
            if let Some((_, evicted)) = self.entries.pop_front() {
                self.used_bytes = self.used_bytes.saturating_sub(evicted.len());
            } else {
                break;
            }
        }
        self.used_bytes += size;
        self.entries.push_back((key, value));
    }
}

static ARTWORK_CACHE: OnceLock<Mutex<ArtworkLruCache>> = OnceLock::new();

#[allow(dead_code)]
pub fn artwork_cache() -> &'static Mutex<ArtworkLruCache> {
    ARTWORK_CACHE.get_or_init(|| Mutex::new(ArtworkLruCache::new(ARTWORK_CACHE_LIMIT_BYTES)))
}

#[derive(Clone, Serialize)]
pub struct PlaybackEvent {
    pub track_id: String,
    pub position: f64,
    pub duration: Option<f64>,
    pub playing: bool,
    pub ended: bool,
}

#[derive(Clone, Serialize)]
pub struct NativeMusicStatus {
    pub worker_initialized: bool,
    pub active: bool,
    pub playing: bool,
    pub muted: bool,
    pub gaming_mode: bool,
    pub track_id: Option<String>,
    pub position: f64,
    pub duration: Option<f64>,
    pub read_buffer_bytes: usize,
    pub artwork_cache_bytes: usize,
    pub artwork_cache_limit_bytes: usize,
}

#[derive(Clone, Serialize)]
pub struct MusicProviderCapabilities {
    pub search: bool,
    pub playback: bool,
    pub metadata: bool,
    pub artwork: bool,
    pub playlists: bool,
    pub seeking: bool,
    pub volume: bool,
    pub authentication: bool,
    pub offline: bool,
}

#[derive(Clone, Serialize)]
pub struct MusicProviderInfo {
    pub id: &'static str,
    pub name: &'static str,
    pub available: bool,
    pub status: &'static str,
    pub capabilities: MusicProviderCapabilities,
}

#[derive(Default)]
struct StatusSnapshot {
    active: bool,
    playing: bool,
    muted: bool,
    track_id: Option<String>,
    position: f64,
    duration: Option<f64>,
}

static STATUS: OnceLock<Mutex<StatusSnapshot>> = OnceLock::new();

fn status_store() -> &'static Mutex<StatusSnapshot> {
    STATUS.get_or_init(|| Mutex::new(StatusSnapshot::default()))
}

enum Command {
    Play {
        path: PathBuf,
        id: String,
        app: tauri::AppHandle,
        volume: f32,
        output: Option<String>,
    },
    Pause,
    Resume,
    Seek(f64),
    Volume(f32),
    Mute(bool),
    Stop,
    Shutdown,
}

type Message = (Command, mpsc::Sender<Result<(), String>>);
static WORKER: OnceLock<Result<mpsc::Sender<Message>, String>> = OnceLock::new();

fn worker() -> Result<&'static mpsc::Sender<Message>, String> {
    WORKER
        .get_or_init(|| {
            let (tx, rx) = mpsc::channel::<Message>();
            std::thread::Builder::new()
                .name("onyx-music".into())
                .spawn(move || run(rx))
                .map_err(|error| format!("Could not start music worker: {error}"))?;
            Ok(tx)
        })
        .as_ref()
        .map_err(Clone::clone)
}

fn validate_seek(seconds: f64) -> Result<Duration, String> {
    if !seconds.is_finite() || seconds < 0.0 {
        Err("Invalid seek position.".into())
    } else {
        Ok(Duration::from_secs_f64(seconds.min(1_000_000_000.0)))
    }
}

fn update_snapshot(event: Option<&PlaybackEvent>, muted: bool) {
    if let Ok(mut snap) = status_store().lock() {
        snap.muted = muted;
        if let Some(ev) = event {
            snap.active = true;
            snap.playing = ev.playing;
            snap.track_id = Some(ev.track_id.clone());
            snap.position = ev.position;
            snap.duration = ev.duration;
        } else {
            snap.active = false;
            snap.playing = false;
            snap.track_id = None;
            snap.position = 0.0;
            snap.duration = None;
        }
    }
}

fn run(rx: mpsc::Receiver<Message>) {
    // OutputStream is deliberately constructed and dropped on this thread.
    let mut active: Option<(OutputStream, Sink, PlaybackEvent, tauri::AppHandle)> = None;
    let mut last_volume: f32 = 0.8;
    let mut muted = false;
    #[cfg(target_os = "windows")]
    let mut mmcss_guard: Option<mmcss::Guard> = None;

    loop {
        let tick_ms = if GAMING_MODE.load(Ordering::Relaxed) {
            GAMING_TICK_MS
        } else {
            NORMAL_TICK_MS
        };
        let message = if active
            .as_ref()
            .is_some_and(|(_, sink, _, _)| !sink.is_paused())
        {
            match rx.recv_timeout(Duration::from_millis(tick_ms)) {
                Ok(message) => Some(message),
                Err(mpsc::RecvTimeoutError::Timeout) => None,
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
        } else {
            // Release MMCSS priority whenever idle or paused to stay gaming-friendly.
            #[cfg(target_os = "windows")]
            {
                mmcss_guard.take();
            }
            match rx.recv() {
                Ok(message) => Some(message),
                Err(_) => break,
            }
        };

        if let Some((command, reply)) = message {
            let result = match command {
                Command::Play {
                    path,
                    id,
                    app,
                    volume,
                    output,
                } => (|| {
                    active.take();
                    #[cfg(target_os = "windows")]
                    {
                        mmcss_guard.take();
                    }
                    let duration = lofty::probe::Probe::open(&path)
                        .and_then(|probe| probe.read())
                        .ok()
                        .map(|audio| audio.properties().duration().as_secs_f64())
                        .filter(|seconds| *seconds > 0.0);
                    let file =
                        std::fs::File::open(path).map_err(|e| format!("Cannot open track: {e}"))?;
                    let reader = BufReader::with_capacity(READ_BUFFER_BYTES, file);
                    let source = Decoder::new(reader)
                        .map_err(|e| format!("Unsupported or damaged audio: {e}"))?;
                    let (stream, handle) = if let Some(name) = output.filter(|s| !s.is_empty()) {
                        let device = rodio::cpal::default_host()
                            .output_devices()
                            .map_err(|e| e.to_string())?
                            .find(|d| d.name().ok().as_deref() == Some(name.as_str()))
                            .ok_or("Selected music output device is unavailable.")?;
                        OutputStream::try_from_device(&device)
                    } else {
                        OutputStream::try_default()
                    }
                    .map_err(|e| format!("Audio output unavailable: {e}"))?;
                    let sink = Sink::try_new(&handle)
                        .map_err(|e| format!("Cannot open audio output: {e}"))?;
                    last_volume = volume.clamp(0.0, 1.0);
                    sink.set_volume(if muted { 0.0 } else { last_volume });
                    sink.append(source);
                    #[cfg(target_os = "windows")]
                    {
                        mmcss_guard = mmcss::Guard::enter();
                    }
                    let event = PlaybackEvent {
                        track_id: id,
                        position: 0.0,
                        duration,
                        playing: true,
                        ended: false,
                    };
                    update_snapshot(Some(&event), muted);
                    active = Some((stream, sink, event, app));
                    Ok(())
                })(),
                Command::Pause => {
                    if let Some((_, sink, event, _)) = &mut active {
                        sink.pause();
                        event.playing = false;
                        update_snapshot(Some(event), muted);
                    }
                    #[cfg(target_os = "windows")]
                    {
                        mmcss_guard.take();
                    }
                    Ok(())
                }
                Command::Resume => {
                    if let Some((_, sink, event, _)) = &mut active {
                        sink.play();
                        event.playing = true;
                        #[cfg(target_os = "windows")]
                        if mmcss_guard.is_none() {
                            mmcss_guard = mmcss::Guard::enter();
                        }
                        update_snapshot(Some(event), muted);
                    }
                    Ok(())
                }
                Command::Seek(seconds) => {
                    let target = validate_seek(seconds);
                    match target {
                        Err(e) => Err(e),
                        Ok(dur) => {
                            if let Some((_, sink, event, _)) = &mut active {
                                let res = sink.try_seek(dur).map_err(|e| e.to_string());
                                if res.is_ok() {
                                    event.position = dur.as_secs_f64();
                                    update_snapshot(Some(event), muted);
                                }
                                res
                            } else {
                                Ok(())
                            }
                        }
                    }
                }
                Command::Volume(volume) => {
                    last_volume = volume.clamp(0.0, 1.0);
                    if let Some((_, sink, _, _)) = &active {
                        sink.set_volume(if muted { 0.0 } else { last_volume });
                    }
                    Ok(())
                }
                Command::Mute(next_muted) => {
                    muted = next_muted;
                    if let Some((_, sink, event, _)) = &active {
                        sink.set_volume(if muted { 0.0 } else { last_volume });
                        update_snapshot(Some(event), muted);
                    } else {
                        update_snapshot(None, muted);
                    }
                    Ok(())
                }
                Command::Stop => {
                    active.take();
                    #[cfg(target_os = "windows")]
                    {
                        mmcss_guard.take();
                    }
                    update_snapshot(None, muted);
                    Ok(())
                }
                Command::Shutdown => {
                    active.take();
                    #[cfg(target_os = "windows")]
                    {
                        mmcss_guard.take();
                    }
                    update_snapshot(None, muted);
                    let _ = reply.send(Ok(()));
                    break;
                }
            };
            let _ = reply.send(result);
        }

        if let Some((_, sink, event, app)) = &mut active {
            event.position = sink.get_pos().as_secs_f64();
            event.playing = !sink.is_paused();
            event.ended = sink.empty();
            let ended = event.ended;
            update_snapshot(Some(event), muted);
            let _ = app.emit("onyx-music-progress", event.clone());
            if ended {
                active.take();
                #[cfg(target_os = "windows")]
                {
                    mmcss_guard.take();
                }
                update_snapshot(None, muted);
            }
        }
    }
}

async fn send(command: Command) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let (reply, response) = mpsc::channel();
        worker()?
            .send((command, reply))
            .map_err(|_| "Music engine stopped.".to_owned())?;
        response
            .recv_timeout(Duration::from_secs(10))
            .map_err(|_| "Music engine did not respond.".to_owned())?
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn music_native_play(
    app: tauri::AppHandle,
    track_id: String,
    volume: f32,
    output: Option<String>,
) -> Result<(), String> {
    let path = super::music::local_track_path(&app, &track_id)?;
    send(Command::Play {
        path,
        id: track_id,
        app,
        volume,
        output,
    })
    .await
}

#[tauri::command]
pub fn music_native_outputs() -> Result<Vec<String>, String> {
    let mut names = rodio::cpal::default_host()
        .output_devices()
        .map_err(|e| e.to_string())?
        .filter_map(|device| device.name().ok())
        .collect::<Vec<_>>();
    names.sort();
    names.dedup();
    Ok(names)
}

#[tauri::command]
pub async fn music_native_control(action: String, value: Option<f64>) -> Result<(), String> {
    if action == "gaming_mode" {
        GAMING_MODE.store(value.unwrap_or(1.0) > 0.5, Ordering::Relaxed);
        return Ok(());
    }
    let command = match action.as_str() {
        "pause" => Command::Pause,
        "resume" => Command::Resume,
        "stop" => Command::Stop,
        "seek" => Command::Seek(value.ok_or("Missing seek position.")?),
        "volume" => Command::Volume(value.ok_or("Missing volume.")? as f32),
        "mute" => Command::Mute(value.unwrap_or(1.0) > 0.5),
        _ => return Err("Unknown playback action.".into()),
    };
    send(command).await
}

#[tauri::command]
pub fn music_native_status() -> NativeMusicStatus {
    let snap = status_store()
        .lock()
        .map(|s| {
            (
                s.active,
                s.playing,
                s.muted,
                s.track_id.clone(),
                s.position,
                s.duration,
            )
        })
        .unwrap_or((false, false, false, None, 0.0, None));
    let cache_bytes = artwork_cache().lock().map(|c| c.used_bytes()).unwrap_or(0);
    NativeMusicStatus {
        worker_initialized: WORKER.get().is_some_and(Result::is_ok),
        active: snap.0,
        playing: snap.1,
        muted: snap.2,
        gaming_mode: GAMING_MODE.load(Ordering::Relaxed),
        track_id: snap.3,
        position: snap.4,
        duration: snap.5,
        read_buffer_bytes: READ_BUFFER_BYTES,
        artwork_cache_bytes: cache_bytes,
        artwork_cache_limit_bytes: ARTWORK_CACHE_LIMIT_BYTES,
    }
}

#[tauri::command]
pub fn music_list_providers() -> Vec<MusicProviderInfo> {
    vec![
        MusicProviderInfo {
            id: "local",
            name: "Local Library",
            available: true,
            status: "ready",
            capabilities: MusicProviderCapabilities {
                search: true,
                playback: true,
                metadata: true,
                artwork: true,
                playlists: true,
                seeking: true,
                volume: true,
                authentication: false,
                offline: true,
            },
        },
        MusicProviderInfo {
            id: "navidrome",
            name: "Navidrome / OpenSubsonic",
            available: true,
            status: "ready",
            capabilities: MusicProviderCapabilities {
                search: true,
                playback: true,
                metadata: true,
                artwork: true,
                playlists: true,
                seeking: true,
                volume: true,
                authentication: true,
                offline: false,
            },
        },
        MusicProviderInfo {
            id: "audius",
            name: "Audius (Artist-Published Catalog)",
            available: true,
            status: "ready",
            capabilities: MusicProviderCapabilities {
                search: true,
                playback: true,
                metadata: true,
                artwork: true,
                playlists: false,
                seeking: true,
                volume: true,
                authentication: false,
                offline: false,
            },
        },
        MusicProviderInfo {
            id: "internet_radio",
            name: "Radio Browser (Live Internet Radio)",
            available: true,
            status: "ready",
            capabilities: MusicProviderCapabilities {
                search: true,
                playback: true,
                metadata: true,
                artwork: true,
                playlists: false,
                seeking: false,
                volume: true,
                authentication: false,
                offline: false,
            },
        },
        MusicProviderInfo {
            id: "spotify",
            name: "Spotify (Official OAuth / Web Playback SDK)",
            available: false,
            status: "planned",
            capabilities: MusicProviderCapabilities {
                search: false,
                playback: false,
                metadata: false,
                artwork: false,
                playlists: false,
                seeking: false,
                volume: false,
                authentication: true,
                offline: false,
            },
        },
        MusicProviderInfo {
            id: "system_media",
            name: "System Media Controls (SMTC / MPRIS)",
            available: cfg!(any(target_os = "windows", target_os = "linux")),
            status: if cfg!(any(target_os = "windows", target_os = "linux")) {
                "platform integration"
            } else {
                "unsupported"
            },
            capabilities: MusicProviderCapabilities {
                search: false,
                playback: false,
                metadata: true,
                artwork: true,
                playlists: false,
                seeking: true,
                volume: false,
                authentication: false,
                offline: true,
            },
        },
    ]
}

pub fn shutdown() {
    if let Some(Ok(worker)) = WORKER.get() {
        let (reply, _) = mpsc::channel();
        let _ = worker.send((Command::Shutdown, reply));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn silent_test_wav() -> Vec<u8> {
        let samples = vec![0u8; 8_000 * 2 * 4];
        let mut wav = Vec::new();
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&(36u32 + samples.len() as u32).to_le_bytes());
        wav.extend_from_slice(b"WAVEfmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&8_000u32.to_le_bytes());
        wav.extend_from_slice(&16_000u32.to_le_bytes());
        wav.extend_from_slice(&2u16.to_le_bytes());
        wav.extend_from_slice(&16u16.to_le_bytes());
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&(samples.len() as u32).to_le_bytes());
        wav.extend_from_slice(&samples);
        wav
    }

    #[test]
    fn decodes_generated_pcm_and_rejects_invalid_input() {
        let source = Decoder::new(std::io::Cursor::new(silent_test_wav())).unwrap();
        assert_eq!(source.count(), 32_000);
        assert!(Decoder::new(std::io::Cursor::new(b"invalid audio".to_vec())).is_err());
    }

    #[test]
    #[ignore = "requires a physical or virtual audio output device"]
    fn live_output_pause_seek_resume() {
        let (_stream, handle) = OutputStream::try_default().expect("default audio output");
        let sink = Sink::try_new(&handle).expect("audio sink");
        sink.set_volume(0.0);
        sink.pause();
        sink.append(Decoder::new(std::io::Cursor::new(silent_test_wav())).unwrap());
        assert!(sink.is_paused());
        sink.try_seek(Duration::from_secs(1)).expect("seek");
        sink.play();
        std::thread::sleep(Duration::from_millis(200));
        assert!(!sink.is_paused());
        assert!(sink.get_pos() >= Duration::from_secs(1));
        sink.stop();
    }

    #[test]
    fn artwork_lru_cache_enforces_strict_byte_limit() {
        let mut cache = ArtworkLruCache::new(10);
        cache.insert("a".into(), "1234".into());
        cache.insert("b".into(), "5678".into());
        assert_eq!(cache.used_bytes(), 8);
        // Touch "a" so "b" becomes least recently used.
        assert_eq!(cache.get("a").as_deref(), Some("1234"));
        // Inserting 5 bytes evicts "b" (4 bytes), leaving "a" + "c" (9 bytes).
        cache.insert("c".into(), "abcde".into());
        assert!(cache.get("b").is_none());
        assert_eq!(cache.get("a").as_deref(), Some("1234"));
        assert_eq!(cache.get("c").as_deref(), Some("abcde"));
        assert_eq!(cache.used_bytes(), 9);
        // Oversized entries are ignored rather than breaking the bound.
        cache.insert("huge".into(), "x".repeat(50));
        assert_eq!(cache.used_bytes(), 9);
    }

    #[test]
    fn validates_seek_bounds_and_provider_registry_honesty() {
        assert!(validate_seek(0.0).is_ok());
        assert!(validate_seek(42.5).is_ok());
        assert!(validate_seek(-1.0).is_err());
        assert!(validate_seek(f64::NAN).is_err());
        assert!(validate_seek(f64::INFINITY).is_err());

        let providers = music_list_providers();
        let ready: Vec<&str> = providers
            .iter()
            .filter(|p| p.available && p.id != "system_media")
            .map(|p| p.id)
            .collect();
        assert_eq!(
            ready,
            vec!["local", "navidrome", "audius", "internet_radio"]
        );
        let system = providers.iter().find(|p| p.id == "system_media").unwrap();
        assert_eq!(
            system.available,
            cfg!(any(target_os = "windows", target_os = "linux"))
        );
        assert!(!system.capabilities.playback);
        for planned in providers
            .iter()
            .filter(|p| !p.available && p.id != "system_media")
        {
            assert_eq!(planned.status, "planned");
            assert!(!planned.capabilities.playback);
        }
    }
}
