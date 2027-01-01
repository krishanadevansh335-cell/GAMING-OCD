use serde::Serialize;
use std::{path::Path, ptr};
use windows::{
    core::{Interface, PWSTR},
    Win32::{
        Foundation::CloseHandle,
        Media::Audio::{
            eMultimedia, eRender, AudioSessionStateActive, AudioSessionStateExpired,
            Endpoints::{IAudioEndpointVolume, IAudioMeterInformation},
            IAudioSessionControl2, IAudioSessionManager2, IMMDevice, IMMDeviceEnumerator,
            ISimpleAudioVolume, MMDeviceEnumerator,
        },
        System::{
            Com::{
                CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_ALL,
                COINIT_MULTITHREADED,
            },
            Threading::{
                OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION,
            },
        },
    },
};

#[derive(Serialize)]
pub struct MixerChannel {
    pub id: String,
    pub name: String,
    pub volume: f32,
    pub muted: bool,
    pub active: bool,
    pub master: bool,
    pub peak: Option<f32>,
}

struct Com;
impl Com {
    fn enter() -> Result<Self, String> {
        unsafe {
            CoInitializeEx(None, COINIT_MULTITHREADED)
                .ok()
                .map_err(|e| e.to_string())?;
        }
        Ok(Self)
    }
}
impl Drop for Com {
    fn drop(&mut self) {
        unsafe {
            CoUninitialize();
        }
    }
}
unsafe fn take_string(value: PWSTR) -> String {
    if value.is_null() {
        return String::new();
    }
    let result = value.to_string().unwrap_or_default();
    CoTaskMemFree(Some(value.0.cast()));
    result
}
unsafe fn default_output() -> Result<IMMDevice, String> {
    let enumerator: IMMDeviceEnumerator =
        CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
    enumerator
        .GetDefaultAudioEndpoint(eRender, eMultimedia)
        .map_err(|e| e.to_string())
}
unsafe fn process_name(pid: u32) -> Option<String> {
    if pid == 0 {
        return None;
    }
    let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
    let mut buffer = vec![0u16; 32768];
    let mut size = buffer.len() as u32;
    let result = QueryFullProcessImageNameW(
        handle,
        PROCESS_NAME_WIN32,
        PWSTR(buffer.as_mut_ptr()),
        &mut size,
    );
    let _ = CloseHandle(handle);
    result.ok()?;
    let path = String::from_utf16_lossy(&buffer[..size as usize]);
    Path::new(&path)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
}
unsafe fn session_id(control: &IAudioSessionControl2) -> Option<String> {
    let value = take_string(control.GetSessionInstanceIdentifier().ok()?);
    (!value.is_empty()).then_some(value)
}

pub fn list_channels() -> Result<Vec<MixerChannel>, String> {
    let _com = Com::enter()?;
    unsafe {
        let device = default_output()?;
        let endpoint: IAudioEndpointVolume = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| e.to_string())?;
        let mut channels = vec![MixerChannel {
            id: "master".into(),
            name: "Default output".into(),
            master: true,
            active: true,
            peak: device
                .Activate::<IAudioMeterInformation>(CLSCTX_ALL, None)
                .ok()
                .and_then(|meter| meter.GetPeakValue().ok()),
            volume: endpoint
                .GetMasterVolumeLevelScalar()
                .map_err(|e| e.to_string())?,
            muted: endpoint.GetMute().map_err(|e| e.to_string())?.as_bool(),
        }];
        let manager: IAudioSessionManager2 = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| e.to_string())?;
        let sessions = manager.GetSessionEnumerator().map_err(|e| e.to_string())?;
        for index in 0..sessions.GetCount().map_err(|e| e.to_string())? {
            let Ok(control) = sessions.GetSession(index) else {
                continue;
            };
            let Ok(state) = control.GetState() else {
                continue;
            };
            if state == AudioSessionStateExpired {
                continue;
            }
            let Ok(control2) = control.cast::<IAudioSessionControl2>() else {
                continue;
            };
            let Some(id) = session_id(&control2) else {
                continue;
            };
            let Ok(volume) = control.cast::<ISimpleAudioVolume>() else {
                continue;
            };
            let Ok(level) = volume.GetMasterVolume() else {
                continue;
            };
            let Ok(mute) = volume.GetMute() else { continue };
            let pid = control2.GetProcessId().unwrap_or(0);
            let display = control
                .GetDisplayName()
                .ok()
                .map(|s| take_string(s))
                .unwrap_or_default();
            let name = if control2.IsSystemSoundsSession().0 == 0 {
                "System sounds".into()
            } else if !display.trim().is_empty() {
                display
            } else {
                process_name(pid).unwrap_or_else(|| format!("Audio session {pid}"))
            };
            channels.push(MixerChannel {
                id: format!("session:{id}"),
                name,
                volume: level,
                muted: mute.as_bool(),
                active: state == AudioSessionStateActive,
                master: false,
                peak: control
                    .cast::<IAudioMeterInformation>()
                    .ok()
                    .and_then(|meter| meter.GetPeakValue().ok()),
            });
        }
        Ok(channels)
    }
}

pub fn set_channel(id: &str, volume: Option<f32>, muted: Option<bool>) -> Result<(), String> {
    if volume.is_some_and(|v| !v.is_finite() || !(0.0..=1.0).contains(&v)) {
        return Err("Volume must be between 0 and 1.".into());
    }
    let _com = Com::enter()?;
    unsafe {
        let device = default_output()?;
        if id == "master" {
            let endpoint: IAudioEndpointVolume = device
                .Activate(CLSCTX_ALL, None)
                .map_err(|e| e.to_string())?;
            if let Some(v) = volume {
                endpoint
                    .SetMasterVolumeLevelScalar(v, ptr::null())
                    .map_err(|e| e.to_string())?;
            }
            if let Some(m) = muted {
                endpoint
                    .SetMute(m, ptr::null())
                    .map_err(|e| e.to_string())?;
            }
            return Ok(());
        }
        let target = id
            .strip_prefix("session:")
            .ok_or("Invalid mixer channel.")?;
        let manager: IAudioSessionManager2 = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| e.to_string())?;
        let sessions = manager.GetSessionEnumerator().map_err(|e| e.to_string())?;
        for index in 0..sessions.GetCount().map_err(|e| e.to_string())? {
            let Ok(control) = sessions.GetSession(index) else {
                continue;
            };
            let Ok(control2) = control.cast::<IAudioSessionControl2>() else {
                continue;
            };
            if session_id(&control2).as_deref() != Some(target) {
                continue;
            }
            let channel: ISimpleAudioVolume = control.cast().map_err(|e| e.to_string())?;
            if let Some(v) = volume {
                channel
                    .SetMasterVolume(v, ptr::null())
                    .map_err(|e| e.to_string())?;
            }
            if let Some(m) = muted {
                channel.SetMute(m, ptr::null()).map_err(|e| e.to_string())?;
            }
            return Ok(());
        }
        Err("Audio session is no longer available on the default output.".into())
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn rejects_invalid_volume_before_accessing_audio() {
        assert!(super::set_channel("master", Some(f32::NAN), None).is_err());
        assert!(super::set_channel("master", Some(1.1), None).is_err());
        assert!(super::set_channel("master", Some(-0.1), None).is_err());
    }

    #[test]
    fn read_only_session_enumeration() {
        match super::list_channels() {
            Ok(channels) => {
                assert!(channels.first().is_some_and(|c| c.master));
                assert!(channels
                    .iter()
                    .all(|c| c.volume.is_finite() && (0.0..=1.0).contains(&c.volume)));
                eprintln!("Read {} mixer channels", channels.len());
            }
            Err(error) => eprintln!("Audio endpoint unavailable on this host: {error}"),
        }
    }
}
