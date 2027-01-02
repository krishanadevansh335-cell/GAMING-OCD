//! MPRIS service. Its D-Bus connection is owned by the media worker.
use super::*;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::sync::{Arc, RwLock};
use zbus::zvariant::{ObjectPath, OwnedValue, Value};

const PATH: &str = "/org/mpris/MediaPlayer2";
fn track_path(id: &str) -> String {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    id.hash(&mut hasher);
    format!("/org/mpris/MediaPlayer2/Track/t{:016x}", hasher.finish())
}

struct Root;

#[zbus::interface(name = "org.mpris.MediaPlayer2")]
impl Root {
    fn raise(&self) {}
    fn quit(&self) {}
    #[zbus(property)]
    fn can_quit(&self) -> bool {
        false
    }
    #[zbus(property)]
    fn can_raise(&self) -> bool {
        false
    }
    #[zbus(property)]
    fn has_track_list(&self) -> bool {
        false
    }
    #[zbus(property)]
    fn identity(&self) -> &str {
        "ONYX Launcher"
    }
    #[zbus(property)]
    fn desktop_entry(&self) -> &str {
        "onyx-launcher"
    }
    #[zbus(property)]
    fn supported_uri_schemes(&self) -> Vec<&str> {
        vec![]
    }
    #[zbus(property)]
    fn supported_mime_types(&self) -> Vec<&str> {
        vec![]
    }
}

struct Player {
    app: AppHandle,
    snapshot: Arc<RwLock<Option<MediaSnapshot>>>,
}

impl Player {
    fn command(&self, action: &str, position: Option<f64>) {
        send_command(&self.app, action, position);
    }
}

#[zbus::interface(name = "org.mpris.MediaPlayer2.Player")]
impl Player {
    fn play(&self) {
        self.command("play", None);
    }
    fn pause(&self) {
        self.command("pause", None);
    }
    fn play_pause(&self) {
        self.command("toggle", None);
    }
    fn stop(&self) {
        self.command("stop", None);
    }
    fn next(&self) {
        self.command("next", None);
    }
    fn previous(&self) {
        self.command("previous", None);
    }
    fn seek(&self, offset: i64) {
        let position = self
            .snapshot
            .read()
            .ok()
            .and_then(|s| s.as_ref().map(|s| s.position))
            .unwrap_or(0.0);
        self.command(
            "seek",
            Some(valid_seconds(position + offset as f64 / 1_000_000.0)),
        );
    }
    fn set_position(&self, track_id: ObjectPath<'_>, position: i64) {
        let matches = self
            .snapshot
            .read()
            .ok()
            .and_then(|s| s.as_ref().map(|s| track_path(&s.track_id)))
            .is_some_and(|path| path == track_id.as_str());
        if matches && position >= 0 {
            self.command("seek", Some(valid_seconds(position as f64 / 1_000_000.0)));
        }
    }
    fn open_uri(&self, _uri: &str) {}
    #[zbus(property)]
    fn playback_status(&self) -> &str {
        match self
            .snapshot
            .read()
            .ok()
            .and_then(|s| s.as_ref().map(|s| s.playing))
        {
            Some(true) => "Playing",
            Some(false) => "Paused",
            None => "Stopped",
        }
    }
    #[zbus(property)]
    fn metadata(&self) -> HashMap<String, OwnedValue> {
        let mut result = HashMap::new();
        let Ok(guard) = self.snapshot.read() else {
            return result;
        };
        let Some(s) = guard.as_ref() else {
            return result;
        };
        let mut insert = |key: &str, value: Value<'_>| {
            if let Ok(value) = OwnedValue::try_from(value) {
                result.insert(key.to_owned(), value);
            }
        };
        let track = track_path(&s.track_id);
        if let Ok(path) = ObjectPath::try_from(track.as_str()) {
            insert("mpris:trackid", Value::from(path));
        }
        insert("xesam:title", Value::from(s.title.as_str()));
        insert("xesam:artist", Value::from(vec![s.artist.as_str()]));
        insert("xesam:album", Value::from(s.album.as_str()));
        if s.duration > 0.0 {
            insert(
                "mpris:length",
                Value::from((s.duration * 1_000_000.0) as i64),
            );
        }
        if let Some(art) = s.artwork.as_deref() {
            insert("mpris:artUrl", Value::from(art));
        }
        result
    }
    #[zbus(property)]
    fn position(&self) -> i64 {
        self.snapshot
            .read()
            .ok()
            .and_then(|s| s.as_ref().map(|s| (s.position * 1_000_000.0) as i64))
            .unwrap_or(0)
    }
    #[zbus(property)]
    fn rate(&self) -> f64 {
        1.0
    }
    #[zbus(property)]
    fn minimum_rate(&self) -> f64 {
        1.0
    }
    #[zbus(property)]
    fn maximum_rate(&self) -> f64 {
        1.0
    }
    #[zbus(property)]
    fn can_go_next(&self) -> bool {
        true
    }
    #[zbus(property)]
    fn can_go_previous(&self) -> bool {
        true
    }
    #[zbus(property)]
    fn can_play(&self) -> bool {
        true
    }
    #[zbus(property)]
    fn can_pause(&self) -> bool {
        true
    }
    #[zbus(property)]
    fn can_seek(&self) -> bool {
        true
    }
    #[zbus(property)]
    fn can_control(&self) -> bool {
        true
    }
}

pub fn run(
    app: AppHandle,
    rx: mpsc::Receiver<Message>,
    ready: mpsc::SyncSender<Result<(), String>>,
) {
    let runtime = match tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .enable_all()
        .build()
    {
        Ok(runtime) => runtime,
        Err(e) => {
            let _ = ready.send(Err(e.to_string()));
            return;
        }
    };
    let snapshot = Arc::new(RwLock::new(None));
    let connection = runtime.block_on(async {
        zbus::connection::Builder::session()?
            .name("org.mpris.MediaPlayer2.onyx")?
            .serve_at(PATH, Root)?
            .serve_at(
                PATH,
                Player {
                    app,
                    snapshot: snapshot.clone(),
                },
            )?
            .build()
            .await
    });
    let connection = match connection {
        Ok(c) => c,
        Err(e) => {
            let _ = ready.send(Err(e.to_string()));
            return;
        }
    };
    if ready.send(Ok(())).is_err() {
        return;
    }
    while let Ok(message) = rx.recv() {
        match message {
            Message::Update(mut next, reply) => {
                let changed = if let Ok(mut current) = snapshot.write() {
                    merge_artwork(&current, &mut next);
                    let changed = match (&*current, &next) {
                        (Some(a), Some(b)) => {
                            a.track_id != b.track_id
                                || a.title != b.title
                                || a.artist != b.artist
                                || a.album != b.album
                                || a.duration != b.duration
                                || a.artwork != b.artwork
                                || a.playing != b.playing
                        }
                        (None, None) => false,
                        _ => true,
                    };
                    *current = next;
                    changed
                } else {
                    false
                };
                let result: Result<(), String> = if changed {
                    runtime
                        .block_on(async {
                            let iface = connection
                                .object_server()
                                .interface::<_, Player>(PATH)
                                .await?;
                            let player = iface.get().await;
                            player
                                .playback_status_changed(iface.signal_emitter())
                                .await?;
                            player.metadata_changed(iface.signal_emitter()).await?;
                            Ok::<_, zbus::Error>(())
                        })
                        .map_err(|e| e.to_string())
                } else {
                    Ok(())
                };
                let _ = reply.send(result);
            }
            Message::Shutdown => break,
        }
    }
    drop(connection);
}
