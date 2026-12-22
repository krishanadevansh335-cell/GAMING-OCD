use gcc_telemetry::frame_monitor::{frame_columns, parse_frame_sample, FrameStats, FrameWindow};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};

const BUNDLED_PRESENTMON_VERSION: &str = "2.6.1";
const SESSION_NAME: &str = "GAMING-OCD-PresentMon";

#[derive(Default)]
struct Capture {
    generation: u64,
    pid: Option<u32>,
    window: FrameWindow,
    error: Option<String>,
}

fn capture() -> &'static Mutex<Capture> {
    static CAPTURE: OnceLock<Mutex<Capture>> = OnceLock::new();
    CAPTURE.get_or_init(|| Mutex::new(Capture::default()))
}

#[derive(Debug, Clone, Serialize)]
pub struct CaptureEngineStatus {
    pub available: bool,
    pub source: String,
    pub version: Option<String>,
    pub path: Option<String>,
    pub etw_note: String,
}

fn resolve_presentmon(override_path: Option<&str>) -> Option<(PathBuf, String)> {
    if let Some(raw) = override_path.map(str::trim).filter(|s| !s.is_empty()) {
        let candidate = PathBuf::from(raw);
        if candidate.is_file() {
            return Some((candidate, "override".into()));
        }
        return None;
    }

    #[cfg(target_os = "windows")]
    {
        // 1. Tauri 2 sidecar placed alongside the desktop executable (installed MSI/NSIS & dev).
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                for name in ["PresentMon.exe", "PresentMon-x86_64-pc-windows-msvc.exe"] {
                    let candidate = dir.join(name);
                    if candidate.is_file() {
                        return Some((candidate, "bundled".into()));
                    }
                }
            }
        }

        // 2. Repository sidecar binary during `cargo run` / `tauri dev`.
        let dev_sidecar = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join("PresentMon-x86_64-pc-windows-msvc.exe");
        if dev_sidecar.is_file() {
            return Some((dev_sidecar, "bundled-dev".into()));
        }

        // 3. Optional fallback if the user already has PresentMon on PATH.
        if let Some(paths) = std::env::var_os("PATH") {
            for dir in std::env::split_paths(&paths) {
                let candidate = dir.join("PresentMon.exe");
                if candidate.is_file() {
                    return Some((candidate, "path".into()));
                }
            }
        }
    }

    None
}

fn format_presentmon_exit(status: Option<std::process::ExitStatus>, stderr: &str) -> String {
    let detail = stderr.trim();
    let lower = detail.to_ascii_lowercase();
    if lower.contains("access is denied")
        || lower.contains("error 5")
        || lower.contains("privilege")
        || lower.contains("performance log users")
        || lower.contains("failed to start trace session")
    {
        return "Windows denied ETW trace access. GCC does not silently elevate privileges. Run GCC as Administrator or add your Windows account to the 'Performance Log Users' group, then retry.".into();
    }
    if !detail.is_empty() {
        return format!("PresentMon exited ({status:?}): {detail}");
    }
    format!(
        "PresentMon ended without a usable capture ({status:?}). Verify ETW permissions (Administrator or 'Performance Log Users')."
    )
}

#[tauri::command]
pub fn get_frame_capture_status() -> CaptureEngineStatus {
    if !cfg!(target_os = "windows") {
        return CaptureEngineStatus {
            available: false,
            source: "unsupported".into(),
            version: None,
            path: None,
            etw_note: "PresentMon ETW capture is Windows-only; Linux/Bazzite uses a separate telemetry provider (MangoHud planned).".into(),
        };
    }

    match resolve_presentmon(None) {
        Some((path, source)) => {
            let version = if source.starts_with("bundled") {
                Some(BUNDLED_PRESENTMON_VERSION.to_owned())
            } else {
                None
            };
            CaptureEngineStatus {
                available: true,
                source,
                version,
                path: Some(path.display().to_string()),
                etw_note: "Requires Windows ETW tracing permission (Administrator or 'Performance Log Users' group).".into(),
            }
        }
        None => CaptureEngineStatus {
            available: false,
            source: "missing".into(),
            version: None,
            path: None,
            etw_note: "Bundled PresentMon sidecar was not found alongside GAMING-OCD.".into(),
        },
    }
}

#[tauri::command]
pub fn get_frame_stats() -> Result<FrameStats, String> {
    let state = capture().lock().map_err(|e| e.to_string())?;
    Ok(state.window.summarize(state.pid, state.error.clone()))
}

#[tauri::command]
pub fn stop_frame_capture() -> Result<(), String> {
    let mut state = capture().lock().map_err(|e| e.to_string())?;
    state.generation += 1;
    state.pid = None;
    state.window.clear();
    state.error = None;
    Ok(())
}

#[tauri::command]
pub async fn start_frame_capture(pid: u32, executable: Option<String>) -> Result<(), String> {
    if !cfg!(target_os = "windows") {
        return Err("PresentMon capture is available on Windows.".into());
    }
    if pid == 0 {
        return Err("A verified running game PID is required.".into());
    }

    let (binary_path, _source) = resolve_presentmon(executable.as_deref()).ok_or_else(|| {
        if executable.as_deref().is_some_and(|s| !s.trim().is_empty()) {
            "The specified PresentMon executable could not be found.".to_owned()
        } else {
            "Built-in PresentMon sidecar was not found in this GAMING-OCD installation.".to_owned()
        }
    })?;

    let mut command = tokio::process::Command::new(&binary_path);
    command.args([
        "--process_id",
        &pid.to_string(),
        "--output_stdout",
        "--no_console_stats",
        "--v1_metrics",
        "--terminate_on_proc_exit",
        "--stop_existing_session",
        "--session_name",
        SESSION_NAME,
    ]);
    command
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true);
    #[cfg(target_os = "windows")]
    command.creation_flags(0x08000000); // CREATE_NO_WINDOW

    let mut child = command.spawn().map_err(|e| {
        format!(
            "Could not start built-in PresentMon ({}): {e}.",
            binary_path.display()
        )
    })?;
    let stdout = child
        .stdout
        .take()
        .ok_or("PresentMon stdout is unavailable.")?;
    let mut stderr = child.stderr.take();

    let generation = {
        let mut state = capture().lock().map_err(|e| e.to_string())?;
        state.generation += 1;
        state.pid = Some(pid);
        state.window.clear();
        state.error = None;
        state.generation
    };

    tauri::async_runtime::spawn(async move {
        let mut lines = BufReader::new(stdout).lines();
        let mut columns = None;
        let mut chain = None;
        let mut tick = tokio::time::interval(Duration::from_millis(250));
        loop {
            tokio::select! {
                _ = tick.tick() => {
                    if capture().lock().map_or(true, |state| state.generation != generation) {
                        let _ = child.kill().await;
                        break;
                    }
                }
                line = lines.next_line() => {
                    match line {
                        Ok(Some(line)) => {
                            if columns.is_none() {
                                columns = frame_columns(&line);
                                continue;
                            }
                            if let Some(cols) = columns {
                                if let Some(sample) = parse_frame_sample(&line, cols, pid, &mut chain) {
                                    if let Ok(mut state) = capture().lock() {
                                        if state.generation != generation {
                                            continue;
                                        }
                                        state.window.push(sample);
                                    }
                                }
                            }
                        }
                        result => {
                            let mut err_buf = String::new();
                            if let Some(mut s) = stderr.take() {
                                let _ = tokio::time::timeout(
                                    Duration::from_millis(250),
                                    s.read_to_string(&mut err_buf),
                                )
                                .await;
                            }
                            let exit = child.wait().await.ok();
                            if let Ok(mut state) = capture().lock() {
                                if state.generation == generation {
                                    state.pid = None;
                                    let failed = result.is_err()
                                        || !exit.is_some_and(|s| s.success())
                                        || columns.is_none();
                                    if failed {
                                        state.error = Some(format_presentmon_exit(exit, &err_buf));
                                    }
                                }
                            }
                            break;
                        }
                    }
                }
            }
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_etw_permission_denial_explicitly() {
        let msg = format_presentmon_exit(
            None,
            "error: failed to start trace session: access is denied (error 5)",
        );
        assert!(msg.contains("Performance Log Users"));
        assert!(msg.contains("does not silently elevate"));
    }

    #[test]
    fn missing_override_returns_none() {
        assert!(resolve_presentmon(Some("nonexistent-presentmon-binary.exe")).is_none());
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn bundled_presentmon_sidecar_resolves_in_dev_workspace() {
        let (path, source) = resolve_presentmon(None).expect("dev sidecar should exist");
        assert!(path.is_file());
        assert!(source == "bundled-dev" || source == "bundled");
    }
}
