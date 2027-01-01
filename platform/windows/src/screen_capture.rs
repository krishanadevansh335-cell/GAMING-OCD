use std::ffi::c_void;
use std::ptr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use windows_capture::capture::{CaptureControl, Context, GraphicsCaptureApiHandler};
use windows_capture::frame::Frame;
use windows_capture::graphics_capture_api::InternalCaptureControl;
use windows_capture::settings::{
    ColorFormat, CursorCaptureSettings, DirtyRegionSettings, DrawBorderSettings,
    MinimumUpdateIntervalSettings, SecondaryWindowSettings, Settings,
};
use windows_capture::window::Window;

const MAX_WIDTH: u32 = 1920;
const MAX_HEIGHT: u32 = 1080;
pub const SHARED_BUFFER_HEADER_BYTES: usize = 32;
pub const SHARED_BUFFER_BYTES: usize =
    SHARED_BUFFER_HEADER_BYTES + (MAX_WIDTH as usize * MAX_HEIGHT as usize * 4);

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeWindowInfo {
    pub hwnd: u64,
    pub title: String,
    pub process_id: u32,
    pub minimized: bool,
}

#[derive(Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NativeCaptureStats {
    pub active: bool,
    pub frames: u64,
    pub elapsed_seconds: f64,
    pub fps: f64,
    pub width: u32,
    pub height: u32,
    pub resize_wall_ms_per_frame: f64,
    pub resize_cpu_ms_per_frame: f64,
    pub process_cpu_percent: f64,
    pub working_set_mb: f64,
    pub private_bytes_mb: f64,
    pub working_set_min_mb: f64,
    pub working_set_max_mb: f64,
    pub private_bytes_min_mb: f64,
    pub private_bytes_max_mb: f64,
    pub memory_samples: u64,
}

#[derive(Default)]
struct Metrics {
    frames: AtomicU64,
    resize_wall_ns: AtomicU64,
    resize_cpu_100ns: AtomicU64,
    width: AtomicU64,
    height: AtomicU64,
}

struct HandlerFlags {
    full_hd: bool,
    buffer_ptr: usize,
    metrics: Arc<Metrics>,
    post_frame: Arc<dyn Fn() + Send + Sync>,
}

struct NativeCapture {
    full_hd: bool,
    buffer_ptr: usize,
    metrics: Arc<Metrics>,
    post_frame: Arc<dyn Fn() + Send + Sync>,
    unpadded: Vec<u8>,
    resize: ResizeBuffer,
}

#[derive(Default)]
struct ResizeBuffer {
    dimensions: (u32, u32, u32, u32),
    columns: Vec<(usize, usize, u32)>,
    rows: Vec<(usize, usize, u32)>,
    pixels: Vec<u8>,
}

fn resize_axis(input: u32, output: u32, stride: usize) -> Vec<(usize, usize, u32)> {
    (0..output)
        .map(|index| {
            let position = (((index as f64 + 0.5) * input as f64 / output as f64) - 0.5)
                .clamp(0.0, (input - 1) as f64);
            let first = position as u32;
            let second = (first + 1).min(input - 1);
            (
                first as usize * stride,
                second as usize * stride,
                ((position - first as f64) * 256.0) as u32,
            )
        })
        .collect()
}

#[inline]
fn blend_rgba(a: u32, b: u32, weight: u32) -> u32 {
    // Two independent 8-bit channels per multiply, separated by 16 bits.
    const MASK: u32 = 0x00ff00ff;
    let inverse = 256 - weight;
    let even = ((a & MASK) * inverse + (b & MASK) * weight) >> 8;
    let odd = (((a >> 8) & MASK) * inverse + ((b >> 8) & MASK) * weight) >> 8;
    (even & MASK) | ((odd & MASK) << 8)
}

impl ResizeBuffer {
    fn scale(&mut self, source: &[u8], dimensions: (u32, u32, u32, u32)) -> Result<&[u8], String> {
        let (width, height, out_width, out_height) = dimensions;
        let stride = width as usize * 4;
        if source.len() < stride * height as usize {
            return Err("WGC returned an invalid RGBA frame buffer".into());
        }
        if self.dimensions != dimensions {
            self.columns = resize_axis(width, out_width, 4);
            self.rows = resize_axis(height, out_height, stride);
            self.pixels
                .resize(out_width as usize * out_height as usize * 4, 0);
            self.dimensions = dimensions;
        }
        let row_bytes = out_width as usize * 4;
        let resize_rows = |output: &mut [u8],
                           rows: &[(usize, usize, u32)],
                           columns: &[(usize, usize, u32)]| {
            let pixel = |offset: usize| {
                u32::from_le_bytes(
                    source[offset..offset + 4]
                        .try_into()
                        .expect("validated RGBA bounds"),
                )
            };
            for (row, &(above, below, vertical)) in output.chunks_exact_mut(row_bytes).zip(rows) {
                for (pixel_out, &(left, right, horizontal)) in row.chunks_exact_mut(4).zip(columns)
                {
                    let top = blend_rgba(pixel(above + left), pixel(above + right), horizontal);
                    let bottom = blend_rgba(pixel(below + left), pixel(below + right), horizontal);
                    pixel_out.copy_from_slice(&blend_rgba(top, bottom, vertical).to_le_bytes());
                }
            }
        };
        if out_width >= 1600 && out_height >= 800 {
            let middle = self.rows.len() / 2;
            let (top, bottom) = self.pixels.split_at_mut(middle * row_bytes);
            let (top_rows, bottom_rows) = self.rows.split_at(middle);
            let columns = &self.columns;
            std::thread::scope(|scope| {
                scope.spawn(move || resize_rows(top, top_rows, columns));
                resize_rows(bottom, bottom_rows, columns);
            });
        } else {
            resize_rows(&mut self.pixels, &self.rows, &self.columns);
        }
        Ok(&self.pixels)
    }
}

impl GraphicsCaptureApiHandler for NativeCapture {
    type Flags = HandlerFlags;
    type Error = String;

    fn new(context: Context<Self::Flags>) -> Result<Self, Self::Error> {
        Ok(Self {
            full_hd: context.flags.full_hd,
            buffer_ptr: context.flags.buffer_ptr,
            metrics: context.flags.metrics,
            post_frame: context.flags.post_frame,
            unpadded: Vec::new(),
            resize: ResizeBuffer::default(),
        })
    }

    fn on_frame_arrived(
        &mut self,
        frame: &mut Frame<'_>,
        _capture_control: InternalCaptureControl,
    ) -> Result<(), Self::Error> {
        let src_width = frame.width();
        let src_height = frame.height();
        if src_width == 0 || src_height == 0 {
            return Ok(());
        }

        let source = frame.buffer().map_err(|error| error.to_string())?;
        let pixels = source.as_nopadding_buffer(&mut self.unpadded);

        let (limit_width, limit_height) = if self.full_hd {
            (1920, 1080)
        } else {
            (1280, 720)
        };
        let scale = (limit_width as f64 / src_width as f64)
            .min(limit_height as f64 / src_height as f64)
            .min(1.0);
        let out_width = even_dimension((src_width as f64 * scale).round() as u32);
        let out_height = even_dimension((src_height as f64 * scale).round() as u32);
        let resize_wall_start = Instant::now();
        let resize_cpu_start = current_thread_cpu_100ns();
        let output_pixels = if out_width == src_width && out_height == src_height {
            pixels
        } else {
            self.resize
                .scale(pixels, (src_width, src_height, out_width, out_height))?
        };
        let resize_wall_ns = resize_wall_start.elapsed().as_nanos() as u64;
        let resize_cpu_100ns = current_thread_cpu_100ns().saturating_sub(resize_cpu_start);

        let header = self.buffer_ptr as *mut u8;
        let payload = unsafe { header.add(SHARED_BUFFER_HEADER_BYTES) };
        let current_sequence = self.metrics.frames.load(Ordering::Relaxed) as u32 + 1;

        // Sequence zero marks a write in progress; the final sequence is written last.
        unsafe {
            ptr::write_volatile(header.cast::<u32>(), 0);
            ptr::copy_nonoverlapping((out_width as u32).to_le_bytes().as_ptr(), header.add(4), 4);
            ptr::copy_nonoverlapping((out_height as u32).to_le_bytes().as_ptr(), header.add(8), 4);
            ptr::copy_nonoverlapping(
                (output_pixels.len() as u32).to_le_bytes().as_ptr(),
                header.add(12),
                4,
            );
            let timestamp_us = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_micros() as u64;
            ptr::copy_nonoverlapping(timestamp_us.to_le_bytes().as_ptr(), header.add(16), 8);
            ptr::copy_nonoverlapping(output_pixels.as_ptr(), payload, output_pixels.len());
            ptr::write_volatile(header.cast::<u32>(), current_sequence.to_le());
        }

        self.metrics.frames.fetch_add(1, Ordering::Relaxed);
        self.metrics
            .resize_wall_ns
            .fetch_add(resize_wall_ns, Ordering::Relaxed);
        self.metrics
            .resize_cpu_100ns
            .fetch_add(resize_cpu_100ns, Ordering::Relaxed);
        self.metrics
            .width
            .store(out_width as u64, Ordering::Relaxed);
        self.metrics
            .height
            .store(out_height as u64, Ordering::Relaxed);
        (self.post_frame)();
        Ok(())
    }
}

struct Session {
    control: CaptureControl<NativeCapture, String>,
    metrics: Arc<Metrics>,
    started: Instant,
    last_process_cpu_100ns: u64,
    last_sample: Instant,
    working_set_min: usize,
    working_set_max: usize,
    private_bytes_min: usize,
    private_bytes_max: usize,
    memory_samples: u64,
}

static SESSION: OnceLock<Mutex<Option<Session>>> = OnceLock::new();

fn session_lock() -> &'static Mutex<Option<Session>> {
    SESSION.get_or_init(|| Mutex::new(None))
}

pub fn list_windows() -> Result<Vec<NativeWindowInfo>, String> {
    let own_process = std::process::id();
    let mut result = Window::enumerate()
        .map_err(|error| error.to_string())?
        .into_iter()
        .filter_map(|window| {
            if !window.is_valid() {
                return None;
            }
            let process_id = window.process_id().ok()?;
            if process_id == own_process {
                return None;
            }
            let title = window.title().ok()?.trim().to_owned();
            if title.is_empty() {
                return None;
            }
            let raw_hwnd = window.as_raw_hwnd() as usize;
            Some(NativeWindowInfo {
                hwnd: raw_hwnd as u64,
                title,
                process_id,
                minimized: unsafe { IsIconic(raw_hwnd as *mut c_void) != 0 },
            })
        })
        .collect::<Vec<_>>();
    result.sort_by(|left, right| left.title.to_lowercase().cmp(&right.title.to_lowercase()));
    Ok(result)
}

pub fn start_capture(
    hwnd: u64,
    full_hd: bool,
    shared_buffer: usize,
    post_frame: Arc<dyn Fn() + Send + Sync>,
) -> Result<(), String> {
    stop_capture()?;

    let handle = hwnd as usize as *mut c_void;
    if !list_windows()?.iter().any(|choice| choice.hwnd == hwnd) {
        return Err("Choose an available application window.".into());
    }
    if unsafe { IsIconic(handle) } != 0 {
        unsafe { ShowWindowAsync(handle, 4) };
        std::thread::sleep(Duration::from_millis(200));
    }

    let window = Window::from_raw_hwnd(handle);
    if !window.is_valid() {
        return Err("The selected window is no longer available for capture".into());
    }
    let metrics = Arc::new(Metrics::default());
    let settings = Settings::new(
        window,
        CursorCaptureSettings::WithCursor,
        DrawBorderSettings::WithoutBorder,
        SecondaryWindowSettings::Default,
        MinimumUpdateIntervalSettings::Custom(Duration::from_millis(30)),
        DirtyRegionSettings::Default,
        ColorFormat::Rgba8,
        HandlerFlags {
            full_hd,
            buffer_ptr: shared_buffer,
            metrics: metrics.clone(),
            post_frame,
        },
    );
    let control =
        NativeCapture::start_free_threaded(settings).map_err(|error| error.to_string())?;
    let process_cpu = process_cpu_100ns();
    *session_lock()
        .lock()
        .map_err(|_| "Native capture state is unavailable".to_string())? = Some(Session {
        control,
        metrics,
        started: Instant::now(),
        last_process_cpu_100ns: process_cpu,
        last_sample: Instant::now(),
        working_set_min: usize::MAX,
        working_set_max: 0,
        private_bytes_min: usize::MAX,
        private_bytes_max: 0,
        memory_samples: 0,
    });
    Ok(())
}

pub fn stop_capture() -> Result<(), String> {
    let session = session_lock()
        .lock()
        .map_err(|_| "Native capture state is unavailable".to_string())?
        .take();
    if let Some(session) = session {
        session.control.stop().map_err(|error| error.to_string())?;
    }
    Ok(())
}

pub fn stats() -> Result<NativeCaptureStats, String> {
    let mut guard = session_lock()
        .lock()
        .map_err(|_| "Native capture state is unavailable".to_string())?;
    let Some(session) = guard.as_mut() else {
        return Ok(NativeCaptureStats::default());
    };
    let now = Instant::now();
    let elapsed = now.duration_since(session.last_sample).as_secs_f64();
    let current_process_cpu = process_cpu_100ns();
    let cpu_delta_100ns = current_process_cpu.saturating_sub(session.last_process_cpu_100ns);
    session.last_process_cpu_100ns = current_process_cpu;
    session.last_sample = now;
    let processors = std::thread::available_parallelism().map_or(1, usize::from) as f64;
    let process_cpu_percent = if elapsed > 0.0 {
        (cpu_delta_100ns as f64 / 10_000_000.0 / elapsed / processors * 100.0).min(100.0)
    } else {
        0.0
    };
    let frames = session.metrics.frames.load(Ordering::Relaxed);
    let resize_wall_ns = session.metrics.resize_wall_ns.load(Ordering::Relaxed);
    let resize_cpu_100ns = session.metrics.resize_cpu_100ns.load(Ordering::Relaxed);
    let memory = process_memory();
    if let Some((working_set, private_bytes)) = memory {
        session.working_set_min = session.working_set_min.min(working_set);
        session.working_set_max = session.working_set_max.max(working_set);
        session.private_bytes_min = session.private_bytes_min.min(private_bytes);
        session.private_bytes_max = session.private_bytes_max.max(private_bytes);
        session.memory_samples += 1;
    }
    let memory_range = if session.memory_samples > 0 {
        1_048_576.0
    } else {
        0.0
    };
    let elapsed_seconds = session.started.elapsed().as_secs_f64();
    Ok(NativeCaptureStats {
        active: !session.control.is_finished(),
        frames,
        elapsed_seconds,
        fps: frames as f64 / elapsed_seconds.max(0.001),
        width: session.metrics.width.load(Ordering::Relaxed) as u32,
        height: session.metrics.height.load(Ordering::Relaxed) as u32,
        resize_wall_ms_per_frame: if frames == 0 {
            0.0
        } else {
            resize_wall_ns as f64 / frames as f64 / 1_000_000.0
        },
        resize_cpu_ms_per_frame: if frames == 0 {
            0.0
        } else {
            resize_cpu_100ns as f64 / frames as f64 / 10_000.0
        },
        process_cpu_percent,
        working_set_mb: memory.map_or(0.0, |value| value.0 as f64 / 1_048_576.0),
        private_bytes_mb: memory.map_or(0.0, |value| value.1 as f64 / 1_048_576.0),
        working_set_min_mb: if session.memory_samples == 0 {
            0.0
        } else {
            session.working_set_min as f64 / memory_range
        },
        working_set_max_mb: session.working_set_max as f64 / memory_range,
        private_bytes_min_mb: if session.memory_samples == 0 {
            0.0
        } else {
            session.private_bytes_min as f64 / memory_range
        },
        private_bytes_max_mb: session.private_bytes_max as f64 / memory_range,
        memory_samples: session.memory_samples,
    })
}

fn even_dimension(value: u32) -> u32 {
    (value.max(2)) & !1
}

#[repr(C)]
#[derive(Default)]
struct FileTime {
    low: u32,
    high: u32,
}

impl FileTime {
    fn value(&self) -> u64 {
        ((self.high as u64) << 32) | self.low as u64
    }
}

fn process_cpu_100ns() -> u64 {
    let (mut created, mut exited, mut kernel, mut user) = (
        FileTime::default(),
        FileTime::default(),
        FileTime::default(),
        FileTime::default(),
    );
    let ok = unsafe {
        GetProcessTimes(
            GetCurrentProcess(),
            (&mut created as *mut FileTime).cast(),
            (&mut exited as *mut FileTime).cast(),
            (&mut kernel as *mut FileTime).cast(),
            (&mut user as *mut FileTime).cast(),
        )
    };
    if ok == 0 {
        0
    } else {
        kernel.value().saturating_add(user.value())
    }
}

fn current_thread_cpu_100ns() -> u64 {
    let (mut created, mut exited, mut kernel, mut user) = (
        FileTime::default(),
        FileTime::default(),
        FileTime::default(),
        FileTime::default(),
    );
    let ok = unsafe {
        GetThreadTimes(
            GetCurrentThread(),
            &mut created,
            &mut exited,
            &mut kernel,
            &mut user,
        )
    };
    if ok == 0 {
        0
    } else {
        kernel.value().saturating_add(user.value())
    }
}

#[repr(C)]
struct ProcessMemoryCountersEx {
    cb: u32,
    page_fault_count: u32,
    peak_working_set_size: usize,
    working_set_size: usize,
    quota_peak_paged_pool_usage: usize,
    quota_paged_pool_usage: usize,
    quota_peak_non_paged_pool_usage: usize,
    quota_non_paged_pool_usage: usize,
    pagefile_usage: usize,
    peak_pagefile_usage: usize,
    private_usage: usize,
}

fn process_memory() -> Option<(usize, usize)> {
    let mut counters = ProcessMemoryCountersEx {
        cb: std::mem::size_of::<ProcessMemoryCountersEx>() as u32,
        page_fault_count: 0,
        peak_working_set_size: 0,
        working_set_size: 0,
        quota_peak_paged_pool_usage: 0,
        quota_paged_pool_usage: 0,
        quota_peak_non_paged_pool_usage: 0,
        quota_non_paged_pool_usage: 0,
        pagefile_usage: 0,
        peak_pagefile_usage: 0,
        private_usage: 0,
    };
    let ok = unsafe { GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, counters.cb) };
    (ok != 0).then_some((counters.working_set_size, counters.private_usage))
}

#[link(name = "kernel32")]
extern "system" {
    fn GetCurrentProcess() -> *mut c_void;
    fn GetCurrentThread() -> *mut c_void;
    fn GetProcessTimes(
        process: *mut c_void,
        created: *mut c_void,
        exited: *mut c_void,
        kernel: *mut c_void,
        user: *mut c_void,
    ) -> i32;
    fn GetThreadTimes(
        thread: *mut c_void,
        created: *mut FileTime,
        exited: *mut FileTime,
        kernel: *mut FileTime,
        user: *mut FileTime,
    ) -> i32;
}

#[link(name = "psapi")]
extern "system" {
    fn GetProcessMemoryInfo(
        process: *mut c_void,
        counters: *mut ProcessMemoryCountersEx,
        size: u32,
    ) -> i32;
}

#[link(name = "user32")]
extern "system" {
    fn IsIconic(hwnd: *mut c_void) -> i32;
    fn ShowWindowAsync(hwnd: *mut c_void, command: i32) -> i32;
}
