//! Operating-system media controls for the ONYX player.
//! The UI owns playback; platform adapters publish its state and forward commands.

use serde::{Deserialize, Serialize};
use std::sync::{mpsc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter};

pub mod external;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaSnapshot {
    pub track_id: String,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub duration: f64,
    pub position: f64,
    pub playing: bool,
    pub artwork: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct MediaCommand {
    pub action: String,
    pub position: Option<f64>,
}

pub(crate) fn send_command(app: &AppHandle, action: &str, position: Option<f64>) {
    let _ = app.emit(
        "onyx-system-media-command",
        MediaCommand {
            action: action.into(),
            position,
        },
    );
}

fn valid_seconds(value: f64) -> f64 {
    if value.is_finite() {
        value.clamp(0.0, 604_800.0)
    } else {
        0.0
    }
}

impl MediaSnapshot {
    fn normalized(mut self) -> Self {
        self.track_id = self.track_id.chars().take(512).collect();
        self.title = self.title.chars().take(512).collect();
        self.artist = self.artist.chars().take(512).collect();
        self.album = self.album.chars().take(512).collect();
        self.duration = valid_seconds(self.duration);
        self.position = valid_seconds(self.position).min(self.duration);
        self.artwork = self.artwork.filter(|s| {
            s.len() <= 2_800_000 && (s.starts_with("data:image/") || s.starts_with("https://"))
        });
        self
    }
}

fn merge_artwork(previous: &Option<MediaSnapshot>, next: &mut Option<MediaSnapshot>) {
    if let (Some(old), Some(new)) = (previous, next) {
        if old.track_id == new.track_id && new.artwork.is_none() {
            new.artwork = old.artwork.clone();
        }
    }
}

enum Message {
    Update(Option<MediaSnapshot>, mpsc::SyncSender<Result<(), String>>),
    Shutdown,
}

static WORKER: OnceLock<Mutex<Option<mpsc::Sender<Message>>>> = OnceLock::new();

#[tauri::command]
pub fn music_system_update(app: AppHandle, snapshot: Option<MediaSnapshot>) -> Result<(), String> {
    let mut worker = WORKER
        .get_or_init(Default::default)
        .lock()
        .map_err(|e| e.to_string())?;
    if worker.is_none() {
        if snapshot.is_none() {
            return Ok(());
        }
        let (tx, rx) = mpsc::channel();
        let (ready_tx, ready_rx) = mpsc::sync_channel(1);
        std::thread::Builder::new()
            .name("onyx-system-media".into())
            .spawn(move || {
                platform::run(app, rx, ready_tx);
            })
            .map_err(|e| e.to_string())?;
        ready_rx.recv().map_err(|e| e.to_string())??;
        *worker = Some(tx);
    }
    let (tx, rx) = mpsc::sync_channel(1);
    let result = worker
        .as_ref()
        .unwrap()
        .send(Message::Update(snapshot.map(MediaSnapshot::normalized), tx))
        .map_err(|e| e.to_string())
        .and_then(|_| rx.recv().map_err(|e| e.to_string()))
        .and_then(|r| r);
    if result.is_err() {
        if let Some(tx) = worker.take() {
            let _ = tx.send(Message::Shutdown);
        }
    }
    result
}

pub fn shutdown() {
    if let Some(lock) = WORKER.get() {
        if let Ok(mut worker) = lock.lock() {
            if let Some(tx) = worker.take() {
                let _ = tx.send(Message::Shutdown);
            }
        }
    }
}

#[cfg(target_os = "windows")]
mod platform {
    use super::*;
    use base64::Engine;
    use windows::core::HSTRING;
    use windows::Foundation::{TimeSpan, TypedEventHandler, Uri};
    use windows::Media::Playback::MediaPlayer;
    use windows::Media::{
        MediaPlaybackStatus, MediaPlaybackType, PlaybackPositionChangeRequestedEventArgs,
        SystemMediaTransportControls, SystemMediaTransportControlsButton,
        SystemMediaTransportControlsButtonPressedEventArgs,
        SystemMediaTransportControlsTimelineProperties,
    };
    use windows::Storage::Streams::{
        DataWriter, InMemoryRandomAccessStream, RandomAccessStreamReference,
    };
    use windows::Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED};

    fn span(seconds: f64) -> TimeSpan {
        TimeSpan {
            Duration: (valid_seconds(seconds) * 10_000_000.0) as i64,
        }
    }

    fn thumbnail(data: &str) -> Option<RandomAccessStreamReference> {
        if data.starts_with("https://") {
            let uri = Uri::CreateUri(&HSTRING::from(data)).ok()?;
            return RandomAccessStreamReference::CreateFromUri(&uri).ok();
        }
        let (_, encoded) = data.split_once(";base64,")?;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(encoded)
            .ok()?;
        let stream = InMemoryRandomAccessStream::new().ok()?;
        let writer = DataWriter::CreateDataWriter(&stream.GetOutputStreamAt(0).ok()?).ok()?;
        writer.WriteBytes(&bytes).ok()?;
        writer.StoreAsync().ok()?.join().ok()?;
        let _ = writer.DetachStream();
        stream.Seek(0).ok()?;
        RandomAccessStreamReference::CreateFromStream(&stream).ok()
    }

    fn update(
        controls: &SystemMediaTransportControls,
        previous: &Option<MediaSnapshot>,
        snapshot: Option<MediaSnapshot>,
    ) -> windows::core::Result<()> {
        let Some(s) = snapshot else {
            controls.SetPlaybackStatus(MediaPlaybackStatus::Stopped)?;
            controls.SetIsEnabled(false)?;
            return Ok(());
        };
        controls.SetIsEnabled(true)?;
        controls.SetPlaybackStatus(if s.playing {
            MediaPlaybackStatus::Playing
        } else {
            MediaPlaybackStatus::Paused
        })?;
        if previous.as_ref().is_none_or(|p| {
            p.track_id != s.track_id
                || p.title != s.title
                || p.artist != s.artist
                || p.album != s.album
                || p.artwork != s.artwork
        }) {
            let display = controls.DisplayUpdater()?;
            display.SetType(MediaPlaybackType::Music)?;
            let music = display.MusicProperties()?;
            music.SetTitle(&HSTRING::from(s.title))?;
            music.SetArtist(&HSTRING::from(s.artist))?;
            music.SetAlbumTitle(&HSTRING::from(s.album))?;
            let art = s.artwork.as_deref().and_then(thumbnail);
            display.SetThumbnail(art.as_ref())?;
            display.Update()?;
        }
        if s.duration > 0.0 {
            let timeline = SystemMediaTransportControlsTimelineProperties::new()?;
            timeline.SetStartTime(span(0.0))?;
            timeline.SetMinSeekTime(span(0.0))?;
            timeline.SetMaxSeekTime(span(s.duration))?;
            timeline.SetEndTime(span(s.duration))?;
            timeline.SetPosition(span(s.position))?;
            controls.UpdateTimelineProperties(&timeline)?;
        }
        Ok(())
    }

    pub fn run(
        app: AppHandle,
        rx: mpsc::Receiver<Message>,
        ready: mpsc::SyncSender<Result<(), String>>,
    ) {
        // WinRT objects are created and released on this dedicated MTA thread.
        if let Err(e) = unsafe { RoInitialize(RO_INIT_MULTITHREADED) } {
            let _ = ready.send(Err(e.to_string()));
            return;
        }
        let result = (|| -> windows::core::Result<_> {
            let player = MediaPlayer::new()?;
            player.SetAutoPlay(false)?;
            player.CommandManager()?.SetIsEnabled(false)?;
            let controls = player.SystemMediaTransportControls()?;
            controls.SetIsPlayEnabled(true)?;
            controls.SetIsPauseEnabled(true)?;
            controls.SetIsStopEnabled(true)?;
            controls.SetIsNextEnabled(true)?;
            controls.SetIsPreviousEnabled(true)?;
            let button_app = app.clone();
            let button_token = controls.ButtonPressed(&TypedEventHandler::<
                SystemMediaTransportControls,
                SystemMediaTransportControlsButtonPressedEventArgs,
            >::new(move |_, args| {
                if let Some(args) = args.as_ref() {
                    let action = match args.Button()? {
                        SystemMediaTransportControlsButton::Play => "play",
                        SystemMediaTransportControlsButton::Pause => "pause",
                        SystemMediaTransportControlsButton::Stop => "stop",
                        SystemMediaTransportControlsButton::Next => "next",
                        SystemMediaTransportControlsButton::Previous => "previous",
                        _ => return Ok(()),
                    };
                    send_command(&button_app, action, None);
                }
                Ok(())
            }))?;
            let seek_token = controls
                .PlaybackPositionChangeRequested(&TypedEventHandler::<
                    SystemMediaTransportControls,
                    PlaybackPositionChangeRequestedEventArgs,
                >::new(move |_, args| {
                    if let Some(args) = args.as_ref() {
                        let position =
                            args.RequestedPlaybackPosition()?.Duration as f64 / 10_000_000.0;
                        send_command(&app, "seek", Some(valid_seconds(position)));
                    }
                    Ok(())
                }))
                .ok();
            controls.SetIsEnabled(false)?;
            Ok((player, controls, button_token, seek_token))
        })();
        match result {
            Ok((player, controls, button_token, seek_token)) => {
                let mut previous = None;
                if ready.send(Ok(())).is_ok() {
                    while let Ok(message) = rx.recv() {
                        match message {
                            Message::Update(mut snapshot, reply) => {
                                merge_artwork(&previous, &mut snapshot);
                                let result = update(&controls, &previous, snapshot.clone())
                                    .map_err(|e| e.to_string());
                                if result.is_ok() {
                                    previous = snapshot;
                                }
                                let _ = reply.send(result);
                            }
                            Message::Shutdown => break,
                        }
                    }
                }
                let _ = controls.RemoveButtonPressed(button_token);
                if let Some(token) = seek_token {
                    let _ = controls.RemovePlaybackPositionChangeRequested(token);
                }
                let _ = controls.SetIsEnabled(false);
                let _ = player.Close();
            }
            Err(e) => {
                let _ = ready.send(Err(e.to_string()));
            }
        }
        unsafe {
            RoUninitialize();
        }
    }

    #[cfg(test)]
    #[test]
    #[ignore = "Requires an interactive Windows media session"]
    fn live_smtc_metadata_round_trip() {
        unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.expect("initialize WinRT");
        {
            let player = MediaPlayer::new().expect("create media player");
            player
                .CommandManager()
                .unwrap()
                .SetIsEnabled(false)
                .unwrap();
            let controls = player.SystemMediaTransportControls().expect("get SMTC");
            let snapshot = Some(MediaSnapshot {
                track_id: "smoke".into(),
                title: "ONYX media test".into(),
                artist: "Test".into(),
                album: "Test".into(),
                duration: 60.0,
                position: 12.0,
                playing: false,
                artwork: Some("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=".into()),
            });
            update(&controls, &None, snapshot.clone())
                .expect("publish paused metadata and artwork");
            let started = std::time::Instant::now();
            for _ in 0..50 {
                update(&controls, &snapshot, snapshot.clone()).expect("update timeline");
            }
            println!("50 paused timeline updates took {:?}", started.elapsed());
            update(&controls, &None, None).expect("disable controls");
            player.Close().unwrap();
        }
        unsafe {
            RoUninitialize();
        }
    }
}

#[cfg(target_os = "linux")]
mod platform;

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
mod platform {
    use super::*;
    pub fn run(
        _: AppHandle,
        _: mpsc::Receiver<Message>,
        ready: mpsc::SyncSender<Result<(), String>>,
    ) {
        let _ = ready.send(Err(
            "System media controls are unavailable on this platform.".into(),
        ));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn normalizes_untrusted_timing_and_metadata() {
        let s = MediaSnapshot {
            track_id: "test".into(),
            title: "x".repeat(600),
            artist: String::new(),
            album: String::new(),
            duration: 30.0,
            position: 900.0,
            playing: true,
            artwork: Some("x".repeat(2_800_001)),
        }
        .normalized();
        assert_eq!(s.title.len(), 512);
        assert_eq!(s.position, 30.0);
        assert!(s.artwork.is_none());
        assert_eq!(valid_seconds(f64::NAN), 0.0);
    }

    #[test]
    fn artwork_is_retained_only_for_the_same_track() {
        let old = Some(MediaSnapshot {
            track_id: "a".into(),
            title: "A".into(),
            artist: String::new(),
            album: String::new(),
            duration: 10.0,
            position: 0.0,
            playing: true,
            artwork: Some("data:image/png;base64,AA==".into()),
        });
        let mut next = old.clone();
        next.as_mut().unwrap().artwork = None;
        merge_artwork(&old, &mut next);
        assert!(next.as_ref().unwrap().artwork.is_some());
        next.as_mut().unwrap().track_id = "b".into();
        next.as_mut().unwrap().artwork = None;
        merge_artwork(&old, &mut next);
        assert!(next.unwrap().artwork.is_none());
    }
}
