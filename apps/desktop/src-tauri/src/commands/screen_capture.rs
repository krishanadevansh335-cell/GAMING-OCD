use std::ffi::c_void;
use std::mem::transmute;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::Duration;

use tauri::{AppHandle, Manager, WebviewWindow};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2Environment12, ICoreWebView2_17, ICoreWebView2_2,
    COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY,
};

const IID_CORE_WEBVIEW2_2: Guid = Guid::new(
    0x9e8f0cf8,
    0xe670,
    0x4b5e,
    [0xb2, 0xbc, 0x73, 0xe0, 0x61, 0xe3, 0x18, 0x4c],
);
const IID_CORE_WEBVIEW2_17: Guid = Guid::new(
    0x702e75d4,
    0xfd44,
    0x434d,
    [0x9d, 0x70, 0x1a, 0x68, 0xa6, 0xb1, 0x19, 0x2a],
);
const IID_WEBVIEW2_ENVIRONMENT_12: Guid = Guid::new(
    0xf503db9b,
    0x739f,
    0x48dd,
    [0xb1, 0x51, 0xfd, 0xfc, 0xf2, 0x53, 0xf5, 0x4e],
);

#[repr(C)]
#[derive(Clone, Copy)]
struct Guid {
    data1: u32,
    data2: u16,
    data3: u16,
    data4: [u8; 8],
}

type SharedBuffer = webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2SharedBuffer;

struct BufferLease {
    pointer: usize,
    window: WebviewWindow,
}

impl Drop for BufferLease {
    fn drop(&mut self) {
        let pointer = self.pointer;
        // Release the owning COM reference on the WebView thread. Pending
        // posts retain their own lease until their UI callbacks finish.
        let _ = self.window.with_webview(move |_| {
            let _buffer: SharedBuffer = unsafe { transmute(pointer as *mut c_void) };
        });
    }
}

impl Guid {
    const fn new(data1: u32, data2: u16, data3: u16, data4: [u8; 8]) -> Self {
        Self {
            data1,
            data2,
            data3,
            data4,
        }
    }
}

#[tauri::command]
pub fn list_native_poc_windows(
) -> Result<Vec<platform_windows::screen_capture::NativeWindowInfo>, String> {
    platform_windows::screen_capture::list_windows()
}

#[tauri::command]
pub async fn start_native_poc_capture(
    app: AppHandle,
    hwnd: u64,
    full_hd: Option<bool>,
) -> Result<(), String> {
    let webview = app
        .get_webview_window("main")
        .ok_or_else(|| "Main WebView was not found".to_string())?;
    let (sender, receiver) = mpsc::sync_channel(1);
    let buffer_window = webview.clone();
    webview
        .with_webview(move |platform_webview| {
            let result = unsafe { create_and_post_shared_buffer(&platform_webview) }.map(
                |(address, pointer)| {
                    (
                        address,
                        Arc::new(BufferLease {
                            pointer,
                            window: buffer_window,
                        }),
                    )
                },
            );
            let _ = sender.send(result);
        })
        .map_err(|error| error.to_string())?;
    let (buffer_address, buffer) = receiver
        .recv_timeout(Duration::from_secs(5))
        .map_err(|_| "Timed out creating the WebView2 shared frame buffer".to_string())??;
    let pending = Arc::new(AtomicBool::new(false));
    let post_window = webview.clone();
    let post_frame: Arc<dyn Fn() + Send + Sync> = Arc::new(move || {
        if pending.swap(true, Ordering::AcqRel) {
            return;
        }
        let pending_for_ui = pending.clone();
        let buffer_for_ui = buffer.clone();
        let posted = post_window.clone().with_webview(move |platform_webview| {
            let _ = unsafe { repost_shared_buffer(&platform_webview, buffer_for_ui.pointer) };
            pending_for_ui.store(false, Ordering::Release);
        });
        if posted.is_err() {
            pending.store(false, Ordering::Release);
        }
    });
    platform_windows::screen_capture::start_capture(
        hwnd,
        full_hd.unwrap_or(false),
        buffer_address,
        post_frame,
    )
}

#[tauri::command]
pub fn stop_native_poc_capture() -> Result<(), String> {
    platform_windows::screen_capture::stop_capture()
}

#[tauri::command]
pub fn native_poc_capture_stats(
) -> Result<platform_windows::screen_capture::NativeCaptureStats, String> {
    platform_windows::screen_capture::stats()
}

unsafe fn create_and_post_shared_buffer(
    platform_webview: &tauri::webview::PlatformWebview,
) -> Result<(usize, usize), String> {
    let controller = platform_webview.controller();
    let core = unsafe { controller.CoreWebView2() }.map_err(|error| error.to_string())?;
    let core_ptr = interface_pointer(&core);
    let core2_ptr = query_interface(core_ptr, IID_CORE_WEBVIEW2_2)?;
    let core17_ptr = query_interface(core_ptr, IID_CORE_WEBVIEW2_17)?;
    let core2: ICoreWebView2_2 = unsafe { transmute(core2_ptr) };
    let core17: ICoreWebView2_17 = unsafe { transmute(core17_ptr) };
    let environment = unsafe { core2.Environment() }.map_err(|error| error.to_string())?;
    let environment_ptr = interface_pointer(&environment);
    let environment12_ptr = query_interface(environment_ptr, IID_WEBVIEW2_ENVIRONMENT_12)?;
    let environment12: ICoreWebView2Environment12 = unsafe { transmute(environment12_ptr) };

    let buffer = unsafe {
        environment12
            .CreateSharedBuffer(platform_windows::screen_capture::SHARED_BUFFER_BYTES as u64)
    }
    .map_err(|error| error.to_string())?;
    let mut address = std::ptr::null_mut();
    unsafe { buffer.Buffer(&mut address) }.map_err(|error| error.to_string())?;
    if address.is_null() {
        return Err("WebView2 returned an empty shared frame buffer".into());
    }
    unsafe {
        core17.PostSharedBufferToScript(&buffer, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY, None)
    }
    .map_err(|error| error.to_string())?;
    let interface_address = interface_pointer(&buffer) as usize;
    std::mem::forget(buffer);
    Ok((address as usize, interface_address))
}

unsafe fn repost_shared_buffer(
    platform_webview: &tauri::webview::PlatformWebview,
    shared_buffer_pointer: usize,
) -> Result<(), String> {
    let controller = platform_webview.controller();
    let core = unsafe { controller.CoreWebView2() }.map_err(|error| error.to_string())?;
    let core17_ptr = query_interface(interface_pointer(&core), IID_CORE_WEBVIEW2_17)?;
    let core17: ICoreWebView2_17 = unsafe { transmute(core17_ptr) };
    let raw_buffer = shared_buffer_pointer as *mut c_void;
    unsafe { add_ref(raw_buffer) };
    let buffer: webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2SharedBuffer =
        unsafe { transmute(raw_buffer) };
    unsafe {
        core17.PostSharedBufferToScript(&buffer, COREWEBVIEW2_SHARED_BUFFER_ACCESS_READ_ONLY, None)
    }
    .map_err(|error| error.to_string())
}

fn interface_pointer<T>(interface: &T) -> *mut c_void {
    unsafe { *(interface as *const T as *const *mut c_void) }
}

unsafe fn query_interface(object: *mut c_void, iid: Guid) -> Result<*mut c_void, String> {
    if object.is_null() {
        return Err("WebView2 returned an empty COM interface".into());
    }
    let vtable = unsafe { *(object as *mut *mut *mut c_void) };
    let query_address = unsafe { *vtable };
    let query: unsafe extern "system" fn(*mut c_void, *const Guid, *mut *mut c_void) -> i32 =
        unsafe { transmute(query_address) };
    let mut result = std::ptr::null_mut();
    let status = unsafe { query(object, &iid, &mut result) };
    if status < 0 || result.is_null() {
        Err(format!(
            "WebView2 shared-buffer interface is unavailable (HRESULT 0x{:08X})",
            status as u32
        ))
    } else {
        Ok(result)
    }
}

unsafe fn add_ref(object: *mut c_void) {
    let vtable = unsafe { *(object as *mut *mut *mut c_void) };
    let add_ref_address = unsafe { *vtable.add(1) };
    let add_ref: unsafe extern "system" fn(*mut c_void) -> u32 =
        unsafe { transmute(add_ref_address) };
    unsafe {
        add_ref(object);
    }
}
