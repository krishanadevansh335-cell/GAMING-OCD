use serde::Serialize;
use std::sync::Mutex;

#[path = "gpu_pdh.rs"]
mod gpu_pdh;

#[derive(Serialize)]
pub struct MemReductStatus {
    available: bool,
    installation: Option<String>,
}

fn find_mem_reduct() -> Option<std::path::PathBuf> {
    #[cfg(target_os = "windows")]
    {
        let mut directories = Vec::new();
        for variable in ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
            if let Some(root) = std::env::var_os(variable) {
                let root = std::path::PathBuf::from(root);
                directories.push(root.join("Mem Reduct"));
                directories.push(root.join("MemReduct"));
                directories.push(root.join("Programs").join("Mem Reduct"));
            }
        }
        if let Some(paths) = std::env::var_os("PATH") {
            directories.extend(std::env::split_paths(&paths));
        }
        directories
            .into_iter()
            .map(|dir| dir.join("memreduct.exe"))
            .find(|path| path.is_file())
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

#[tauri::command]
pub fn get_mem_reduct_status() -> MemReductStatus {
    let installation = find_mem_reduct().map(|path| path.display().to_string());
    MemReductStatus {
        available: installation.is_some(),
        installation,
    }
}

/// Run the installed Mem Reduct utility's documented default cleanup command.
#[tauri::command]
pub async fn run_mem_reduct() -> Result<(), String> {
    let path = find_mem_reduct().ok_or("Mem Reduct was not found on Windows.")?;
    let status = tokio::task::spawn_blocking(move || {
        std::process::Command::new(path).arg("-clean").status()
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| {
        format!("Could not start Mem Reduct: {e}. It may require administrator approval.")
    })?;
    if !status.success() {
        return Err(format!("Mem Reduct exited with {status}."));
    }
    Ok(())
}

#[derive(Serialize)]
pub struct PerformanceMetrics {
    cpu_percent: Option<f64>,
    ram_used_mb: u64,
    ram_total_mb: u64,
}

static PREVIOUS_CPU: Mutex<Option<(u64, u64)>> = Mutex::new(None);

#[derive(Serialize)]
pub struct GpuSample {
    name: String,
    utilization_percent: Option<f64>,
    temperature_celsius: Option<f64>,
    memory_used_mib: Option<u64>,
    memory_total_mib: Option<u64>,
}

fn parse_gpu_samples(output: &str) -> Vec<GpuSample> {
    output
        .lines()
        .filter_map(|line| {
            let fields: Vec<_> = line.split(',').map(str::trim).collect();
            if fields.len() != 5 || fields[0].is_empty() {
                return None;
            }
            let percent = fields[1]
                .parse::<f64>()
                .ok()
                .filter(|v| (0.0..=100.0).contains(v));
            let temperature = fields[2].parse::<f64>().ok().filter(|v| v.is_finite());
            Some(GpuSample {
                name: fields[0].to_owned(),
                utilization_percent: percent,
                temperature_celsius: temperature,
                memory_used_mib: fields[3].parse().ok(),
                memory_total_mib: fields[4].parse().ok(),
            })
        })
        .collect()
}

#[cfg(test)]
mod gpu_tests {
    use super::parse_gpu_samples;

    #[test]
    fn parses_multiple_gpus_and_preserves_unavailable_values() {
        let samples =
            parse_gpu_samples("GPU A, 42, 65, 1024, 8192\nGPU B, N/A, N/A, N/A, 4096\ninvalid");
        assert_eq!(samples.len(), 2);
        assert_eq!(samples[0].utilization_percent, Some(42.0));
        assert_eq!(samples[1].temperature_celsius, None);
        assert_eq!(samples[1].memory_total_mib, Some(4096));
        assert_eq!(
            parse_gpu_samples("GPU, 101, NaN, 0, 1")[0].utilization_percent,
            None
        );
    }
}

/// Read-only NVIDIA telemetry. Other vendors may not provide nvidia-smi.
#[tauri::command]
pub async fn get_gpu_metrics() -> Result<Vec<GpuSample>, String> {
    match nvidia_gpu_metrics().await {
        Ok(samples) => return Ok(samples),
        Err(nvidia_error) => {
            #[cfg(target_os = "windows")]
            {
                let samples = tokio::task::spawn_blocking(gpu_pdh::sample)
                    .await
                    .map_err(|error| error.to_string())?
                    .map_err(|error| format!("{nvidia_error} {error}"))?;
                return Ok(samples
                    .into_iter()
                    .map(|(adapter, utilization)| GpuSample {
                        name: format!("Windows GPU {adapter}"),
                        utilization_percent: Some(utilization),
                        temperature_celsius: None,
                        memory_used_mib: None,
                        memory_total_mib: None,
                    })
                    .collect());
            }
            #[cfg(not(target_os = "windows"))]
            return Err(nvidia_error);
        }
    }
}

async fn nvidia_gpu_metrics() -> Result<Vec<GpuSample>, String> {
    let mut command = tokio::process::Command::new("nvidia-smi");
    command.args([
        "--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total",
        "--format=csv,noheader,nounits",
    ]);
    command.kill_on_drop(true);
    #[cfg(target_os = "windows")]
    command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    let output = tokio::time::timeout(std::time::Duration::from_secs(4), command.output())
        .await
        .map_err(|_| "GPU telemetry timed out.".to_owned())?
        .map_err(|_| "NVIDIA telemetry is unavailable on this device.".to_owned())?;
    if !output.status.success() {
        return Err("NVIDIA telemetry could not be read.".into());
    }
    let samples = parse_gpu_samples(&String::from_utf8_lossy(&output.stdout));
    if samples.is_empty() {
        return Err("No GPU telemetry was reported.".into());
    }
    Ok(samples)
}

/// Release reclaimable pages belonging to this application only.
#[tauri::command]
pub fn reduce_app_memory() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetCurrentProcess() -> *mut std::ffi::c_void;
        }
        #[link(name = "psapi")]
        extern "system" {
            fn EmptyWorkingSet(process: *mut std::ffi::c_void) -> i32;
        }
        if unsafe { EmptyWorkingSet(GetCurrentProcess()) } == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
        Ok(())
    }
    #[cfg(target_os = "linux")]
    {
        #[cfg(target_env = "gnu")]
        {
            extern "C" {
                fn malloc_trim(pad: usize) -> i32;
            }
            unsafe {
                malloc_trim(0);
            }
            Ok(())
        }
        #[cfg(not(target_env = "gnu"))]
        {
            Err("Application memory trimming is unavailable on this system.".into())
        }
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Err("Application memory trimming is unavailable on this system.".into())
    }
}

#[cfg(target_os = "windows")]
fn system_sample() -> Result<((u64, u64), (u64, u64)), String> {
    #[repr(C)]
    #[derive(Default)]
    struct FileTime {
        low: u32,
        high: u32,
    }
    impl FileTime {
        fn value(&self) -> u64 {
            (u64::from(self.high) << 32) | u64::from(self.low)
        }
    }
    #[repr(C)]
    struct MemoryStatus {
        length: u32,
        load: u32,
        total_phys: u64,
        avail_phys: u64,
        total_page: u64,
        avail_page: u64,
        total_virtual: u64,
        avail_virtual: u64,
        avail_extended: u64,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetSystemTimes(idle: *mut FileTime, kernel: *mut FileTime, user: *mut FileTime) -> i32;
        fn GlobalMemoryStatusEx(status: *mut MemoryStatus) -> i32;
    }
    let (mut idle, mut kernel, mut user) = (
        FileTime::default(),
        FileTime::default(),
        FileTime::default(),
    );
    let mut memory: MemoryStatus = unsafe { std::mem::zeroed() };
    memory.length = std::mem::size_of::<MemoryStatus>() as u32;
    if unsafe { GetSystemTimes(&mut idle, &mut kernel, &mut user) } == 0
        || unsafe { GlobalMemoryStatusEx(&mut memory) } == 0
    {
        return Err("Could not read system metrics.".into());
    }
    Ok((
        (kernel.value() + user.value(), idle.value()),
        (memory.total_phys, memory.avail_phys),
    ))
}

#[cfg(target_os = "linux")]
fn system_sample() -> Result<((u64, u64), (u64, u64)), String> {
    let stat = std::fs::read_to_string("/proc/stat").map_err(|e| e.to_string())?;
    let cpu = stat
        .lines()
        .next()
        .ok_or("Missing CPU metrics")?
        .split_whitespace()
        .skip(1)
        .take(8)
        .map(|s| s.parse::<u64>())
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    if cpu.len() < 4 {
        return Err("Incomplete CPU metrics".into());
    }
    let idle = cpu[3] + cpu.get(4).copied().unwrap_or(0);
    let mem = std::fs::read_to_string("/proc/meminfo").map_err(|e| e.to_string())?;
    let value = |key: &str| -> Option<u64> {
        mem.lines()
            .find_map(|line| {
                line.strip_prefix(key)?
                    .split_whitespace()
                    .next()?
                    .parse::<u64>()
                    .ok()
            })
            .map(|kb| kb * 1024)
    };
    Ok((
        (cpu.iter().sum(), idle),
        (
            value("MemTotal:").ok_or("Missing RAM total")?,
            value("MemAvailable:").ok_or("Missing available RAM")?,
        ),
    ))
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn system_sample() -> Result<((u64, u64), (u64, u64)), String> {
    Err("System metrics are unavailable on this operating system.".into())
}

#[tauri::command]
pub fn get_performance_metrics() -> Result<PerformanceMetrics, String> {
    let mut previous = PREVIOUS_CPU.lock().map_err(|e| e.to_string())?;
    let ((total, idle), (ram_total, ram_available)) = system_sample()?;
    let cpu_percent = previous.and_then(|(old_total, old_idle)| {
        let delta = total.checked_sub(old_total)?;
        let idle_delta = idle.checked_sub(old_idle)?;
        (delta > 0).then(|| (100.0 * (1.0 - idle_delta as f64 / delta as f64)).clamp(0.0, 100.0))
    });
    *previous = Some((total, idle));
    Ok(PerformanceMetrics {
        cpu_percent,
        ram_used_mb: ram_total.saturating_sub(ram_available) / 1_048_576,
        ram_total_mb: ram_total / 1_048_576,
    })
}

#[cfg(all(test, any(target_os = "windows", target_os = "linux")))]
mod system_metric_tests {
    use super::*;

    #[test]
    fn live_system_samples_have_valid_memory_and_cpu_bounds() {
        let first = get_performance_metrics().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(150));
        let second = get_performance_metrics().unwrap();
        assert!(first.ram_total_mb > 0);
        assert!(second.ram_used_mb <= second.ram_total_mb);
        assert!(second
            .cpu_percent
            .is_some_and(|v| (0.0..=100.0).contains(&v)));
    }
}

#[derive(Serialize)]
pub struct PowerProfiles {
    available: Vec<PowerProfile>,
    active: Option<String>,
}

#[derive(Serialize)]
pub struct PowerProfile {
    id: String,
    name: String,
}

fn command_output(program: &str, args: &[&str]) -> Result<String, String> {
    let output = std::process::Command::new(program)
        .args(args)
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

#[cfg(target_os = "windows")]
fn scheme_id(line: &str) -> Option<&str> {
    line.split_whitespace().find(|part| {
        part.len() == 36
            && part.bytes().enumerate().all(|(i, b)| {
                if [8, 13, 18, 23].contains(&i) {
                    b == b'-'
                } else {
                    b.is_ascii_hexdigit()
                }
            })
    })
}

#[tauri::command]
pub fn get_default_keep_running() -> Vec<String> {
    platform_windows::GameModeConfig::default().keep_running
}

#[tauri::command]
pub fn get_power_profiles() -> Result<PowerProfiles, String> {
    #[cfg(target_os = "windows")]
    {
        let output = command_output("powercfg", &["/list"])?;
        let mut available = Vec::new();
        let mut active = platform_windows::get_active_power_scheme().ok();
        for line in output.lines() {
            if let Some(id) = scheme_id(line) {
                let name = line
                    .split_once('(')
                    .and_then(|(_, s)| s.rsplit_once(')'))
                    .map(|(name, _)| name.to_owned())
                    .unwrap_or_else(|| id.to_owned());
                if active.is_none() && line.contains('*') {
                    active = Some(id.to_owned());
                }
                available.push(PowerProfile {
                    id: id.to_owned(),
                    name,
                });
            }
        }
        Ok(PowerProfiles { available, active })
    }
    #[cfg(target_os = "linux")]
    {
        let active = command_output("powerprofilesctl", &["get"])?;
        let list = command_output("powerprofilesctl", &["list"])?;
        let available = list
            .lines()
            .filter_map(|line| {
                let id = line
                    .trim()
                    .trim_start_matches('*')
                    .trim()
                    .strip_suffix(':')?;
                ["power-saver", "balanced", "performance"]
                    .contains(&id)
                    .then(|| PowerProfile {
                        id: id.to_owned(),
                        name: id.to_owned(),
                    })
            })
            .collect();
        Ok(PowerProfiles {
            available,
            active: Some(active.trim().to_owned()),
        })
    }
    #[cfg(not(any(target_os = "windows", target_os = "linux")))]
    {
        Err("Power profiles are unavailable on this operating system.".into())
    }
}

#[tauri::command]
pub fn set_power_profile(id: String) -> Result<(), String> {
    let profiles = get_power_profiles()?;
    if !profiles.available.iter().any(|p| p.id == id) {
        return Err("Unknown power profile.".into());
    }
    #[cfg(target_os = "windows")]
    {
        command_output("powercfg", &["/setactive", &id])?;
    }
    #[cfg(target_os = "linux")]
    {
        command_output("powerprofilesctl", &["set", &id])?;
    }
    Ok(())
}
