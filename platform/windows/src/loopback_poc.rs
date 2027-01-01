use std::mem::{size_of, ManuallyDrop};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    mpsc, Arc,
};
use std::time::Duration;

use windows::core::{implement, Interface, Ref, HRESULT};
use windows::Win32::Foundation::HWND;
use windows::Win32::Media::Audio::*;
use windows::Win32::System::Com::StructuredStorage::{
    PROPVARIANT, PROPVARIANT_0, PROPVARIANT_0_0, PROPVARIANT_0_0_0,
};
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, BLOB, COINIT_MULTITHREADED};
use windows::Win32::System::Variant::VT_BLOB;
use windows::Win32::UI::WindowsAndMessaging::*;

#[implement(IActivateAudioInterfaceCompletionHandler)]
struct Completion(mpsc::SyncSender<()>);

impl IActivateAudioInterfaceCompletionHandler_Impl for Completion_Impl {
    fn ActivateCompleted(
        &self,
        _: Ref<IActivateAudioInterfaceAsyncOperation>,
    ) -> windows::core::Result<()> {
        let _ = self.0.try_send(());
        Ok(())
    }
}

struct ComApartment;
impl Drop for ComApartment {
    fn drop(&mut self) {
        unsafe { CoUninitialize() };
    }
}

pub fn capture(
    handle: usize,
    stop: Arc<AtomicBool>,
    mut ready: impl FnMut(),
    mut push: impl FnMut(Vec<u8>),
) -> Result<(), String> {
    unsafe { capture_inner(handle, stop, &mut ready, &mut push) }.map_err(|e| e.to_string())
}

unsafe fn capture_inner(
    handle: usize,
    stop: Arc<AtomicBool>,
    ready: &mut dyn FnMut(),
    push: &mut dyn FnMut(Vec<u8>),
) -> windows::core::Result<()> {
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
        let _apartment = ComApartment;
        let window = HWND(handle as *mut _);
        let mut pid = 0;
        GetWindowThreadProcessId(window, Some(&mut pid));
        if pid == 0 || pid == std::process::id() || !IsWindowVisible(window).as_bool() {
            return Err(windows::core::Error::new(
                HRESULT(0x80070057_u32 as i32),
                "Choose an open window in another app.",
            ));
        }
        let mut params = AUDIOCLIENT_ACTIVATION_PARAMS {
            ActivationType: AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK,
            Anonymous: AUDIOCLIENT_ACTIVATION_PARAMS_0 {
                ProcessLoopbackParams: AUDIOCLIENT_PROCESS_LOOPBACK_PARAMS {
                    TargetProcessId: pid,
                    ProcessLoopbackMode: PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE,
                },
            },
        };
        // The blob borrows stack storage. PROPVARIANT's normal destructor
        // calls PropVariantClear, which would free the blob as COM memory.
        let variant = ManuallyDrop::new(PROPVARIANT {
            Anonymous: PROPVARIANT_0 {
                Anonymous: ManuallyDrop::new(PROPVARIANT_0_0 {
                    vt: VT_BLOB,
                    wReserved1: 0,
                    wReserved2: 0,
                    wReserved3: 0,
                    Anonymous: PROPVARIANT_0_0_0 {
                        blob: BLOB {
                            cbSize: size_of::<AUDIOCLIENT_ACTIVATION_PARAMS>() as u32,
                            pBlobData: (&mut params as *mut AUDIOCLIENT_ACTIVATION_PARAMS).cast(),
                        },
                    },
                }),
            },
        });
        let (signal, completed) = mpsc::sync_channel(1);
        let handler: IActivateAudioInterfaceCompletionHandler = Completion(signal).into();
        let operation = ActivateAudioInterfaceAsync(
            VIRTUAL_AUDIO_DEVICE_PROCESS_LOOPBACK,
            &IAudioClient::IID,
            Some(&*variant),
            &handler,
        )?;
        completed
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| {
                windows::core::Error::new(
                    HRESULT(0x800705B4_u32 as i32),
                    "WASAPI activation timed out.",
                )
            })?;
        let mut status = HRESULT(0);
        let mut activated = None;
        operation.GetActivateResult(&mut status, &mut activated)?;
        status.ok()?;
        let client: IAudioClient = activated.ok_or_else(windows::core::Error::empty)?.cast()?;
        let format = WAVEFORMATEX {
            wFormatTag: 1,
            nChannels: 2,
            nSamplesPerSec: 44100,
            nAvgBytesPerSec: 176400,
            nBlockAlign: 4,
            wBitsPerSample: 16,
            cbSize: 0,
        };
        client.Initialize(
            AUDCLNT_SHAREMODE_SHARED,
            AUDCLNT_STREAMFLAGS_LOOPBACK | AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM,
            0,
            0,
            &format,
            None,
        )?;
        let reader: IAudioCaptureClient = client.GetService()?;
        client.Start()?;
        ready();
        let result = (|| {
            while !stop.load(Ordering::Acquire) {
                let mut current_pid = 0;
                GetWindowThreadProcessId(window, Some(&mut current_pid));
                if current_pid != pid {
                    break;
                }
                while reader.GetNextPacketSize()? != 0 && !stop.load(Ordering::Acquire) {
                    let (mut data, mut frames, mut flags) = (std::ptr::null_mut(), 0, 0);
                    reader.GetBuffer(&mut data, &mut frames, &mut flags, None, None)?;
                    let bytes = frames as usize * 4;
                    let packet = if data.is_null() || flags & 2 != 0 {
                        vec![0; bytes]
                    } else {
                        std::slice::from_raw_parts(data, bytes).to_vec()
                    };
                    reader.ReleaseBuffer(frames)?;
                    push(packet);
                }
                std::thread::sleep(Duration::from_millis(8));
            }
            Ok(())
        })();
        let _ = client.Stop();
        result
    }
}
