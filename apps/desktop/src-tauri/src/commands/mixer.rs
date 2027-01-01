use serde::Serialize;

#[derive(Serialize)]
pub struct Channel {
    id: String,
    name: String,
    volume: f32,
    muted: bool,
    active: bool,
    master: bool,
    peak: Option<f32>,
}

#[tauri::command]
pub async fn mixer_list() -> Result<Vec<Channel>, String> {
    #[cfg(windows)]
    {
        tokio::task::spawn_blocking(|| {
            platform_windows::audio_mixer::list_channels().map(|channels| {
                channels
                    .into_iter()
                    .map(|c| Channel {
                        id: c.id,
                        name: c.name,
                        volume: c.volume,
                        muted: c.muted,
                        active: c.active,
                        master: c.master,
                        peak: c.peak,
                    })
                    .collect()
            })
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        Err("The system audio mixer is currently available on Windows.".into())
    }
}

#[tauri::command]
pub async fn mixer_set(id: String, volume: Option<f32>, muted: Option<bool>) -> Result<(), String> {
    #[cfg(windows)]
    {
        tokio::task::spawn_blocking(move || {
            platform_windows::audio_mixer::set_channel(&id, volume, muted)
        })
        .await
        .map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = (id, volume, muted);
        Err("The system audio mixer is currently available on Windows.".into())
    }
}
