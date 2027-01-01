use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Sensor {
    id: String,
    parent: String,
    hardware: String,
    name: String,
    kind: String,
    value: f64,
}

#[derive(Debug, Default, Serialize)]
pub struct Battery {
    percent: Option<u8>,
    charging: Option<bool>,
    on_ac: Option<bool>,
    present: Option<bool>,
}

#[derive(Serialize)]
pub struct HardwareSnapshot {
    sensors: Vec<Sensor>,
    battery: Battery,
    sources: Vec<String>,
    thermal_throttling: Option<bool>,
    notices: Vec<String>,
}

fn valid_sensor(s: &Sensor) -> bool {
    s.value.is_finite()
        && !s.name.is_empty()
        && !s.id.is_empty()
        && matches!(
            s.kind.as_str(),
            "Temperature"
                | "Clock"
                | "Fan"
                | "Power"
                | "Load"
                | "Data"
                | "SmallData"
                | "Voltage"
                | "Factor"
                | "Level"
        )
}

fn thermal_evidence(sensors: &[Sensor]) -> Option<bool> {
    // A temperature alone does not establish throttling.
    let mut found = false;
    let mut active = false;
    for sensor in sensors {
        let name = sensor.name.to_ascii_lowercase();
        if name.contains("thermal throttling") || name.contains("thermal throttle") {
            found = true;
            active |= sensor.value > 0.0;
        }
    }
    found.then_some(active)
}

#[cfg(windows)]
fn battery() -> Battery {
    #[repr(C)]
    struct Status {
        ac: u8,
        flags: u8,
        percent: u8,
        saver: u8,
        remaining: u32,
        full: u32,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetSystemPowerStatus(status: *mut Status) -> i32;
    }
    let mut s = Status {
        ac: 255,
        flags: 255,
        percent: 255,
        saver: 0,
        remaining: 0,
        full: 0,
    };
    if unsafe { GetSystemPowerStatus(&mut s) } == 0 {
        return Battery::default();
    }
    Battery {
        percent: (s.percent <= 100).then_some(s.percent),
        charging: (s.flags != 255 && s.flags & 128 == 0).then_some(s.flags & 8 != 0),
        on_ac: match s.ac {
            0 => Some(false),
            1 => Some(true),
            _ => None,
        },
        present: (s.flags != 255).then_some(s.flags & 128 == 0),
    }
}

#[cfg(target_os = "linux")]
fn linux_sensors() -> Vec<Sensor> {
    let Ok(chips) = std::fs::read_dir("/sys/class/hwmon") else {
        return vec![];
    };
    let mut sensors = Vec::new();
    for chip in chips.flatten() {
        let path = chip.path();
        let hardware = std::fs::read_to_string(path.join("name"))
            .unwrap_or_default()
            .trim()
            .to_owned();
        if hardware.is_empty() {
            continue;
        }
        let Ok(files) = std::fs::read_dir(&path) else {
            continue;
        };
        for file in files.flatten() {
            if sensors.len() >= 256 {
                return sensors;
            }
            let name = file.file_name().to_string_lossy().into_owned();
            let Some(stem) = name
                .strip_suffix("_input")
                .or_else(|| name.strip_suffix("_average"))
            else {
                continue;
            };
            let (kind, divisor) = if stem.starts_with("temp") {
                ("Temperature", 1000.0)
            } else if stem.starts_with("fan") {
                ("Fan", 1.0)
            } else if stem.starts_with("power") {
                ("Power", 1_000_000.0)
            } else if stem.starts_with("freq") {
                ("Clock", 1_000_000.0)
            } else {
                continue;
            };
            let Some(value) = std::fs::read_to_string(file.path())
                .ok()
                .and_then(|v| v.trim().parse::<f64>().ok())
            else {
                continue;
            };
            let label = std::fs::read_to_string(path.join(format!("{stem}_label")))
                .ok()
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| stem.to_owned());
            let sensor = Sensor {
                id: file.path().display().to_string(),
                parent: path.display().to_string(),
                hardware: hardware.clone(),
                name: label,
                kind: kind.into(),
                value: value / divisor,
            };
            if valid_sensor(&sensor) {
                sensors.push(sensor);
            }
        }
    }
    sensors
}

#[cfg(target_os = "linux")]
fn battery() -> Battery {
    let Ok(entries) = std::fs::read_dir("/sys/class/power_supply") else {
        return Battery::default();
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if std::fs::read_to_string(path.join("type"))
            .unwrap_or_default()
            .trim()
            != "Battery"
        {
            continue;
        }
        let status = std::fs::read_to_string(path.join("status")).unwrap_or_default();
        return Battery {
            present: Some(true),
            percent: std::fs::read_to_string(path.join("capacity"))
                .ok()
                .and_then(|s| s.trim().parse::<u8>().ok())
                .filter(|p| *p <= 100),
            charging: match status.trim() {
                "Charging" => Some(true),
                "Discharging" | "Full" | "Not charging" => Some(false),
                _ => None,
            },
            on_ac: None,
        };
    }
    Battery {
        present: Some(false),
        ..Battery::default()
    }
}
#[cfg(not(any(windows, target_os = "linux")))]
fn battery() -> Battery {
    Battery::default()
}

#[cfg(windows)]
async fn lhm_sensors() -> Result<Vec<Sensor>, String> {
    let mut command = tokio::process::Command::new("powershell.exe");
    command.args([
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        include_str!("read_hardware_sensors.ps1"),
    ]);
    command.creation_flags(0x08000000);
    command.kill_on_drop(true);
    let output = tokio::time::timeout(std::time::Duration::from_secs(10), command.output())
        .await
        .map_err(|_| "Hardware sensor query timed out.".to_owned())?
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err("LibreHardwareMonitor WMI is unavailable.".into());
    }
    let sensors: Vec<Sensor> = serde_json::from_slice(&output.stdout)
        .map_err(|_| "Invalid hardware sensor response.".to_owned())?;
    Ok(sensors.into_iter().filter(valid_sensor).collect())
}

#[cfg(windows)]
async fn nvidia_sensors() -> Vec<Sensor> {
    let mut command = tokio::process::Command::new("nvidia-smi");
    command.args(["--query-gpu=name,temperature.gpu,clocks.current.graphics,clocks.current.memory,fan.speed,power.draw", "--format=csv,noheader,nounits"]);
    command.creation_flags(0x08000000);
    command.kill_on_drop(true);
    let Ok(Ok(output)) =
        tokio::time::timeout(std::time::Duration::from_secs(5), command.output()).await
    else {
        return vec![];
    };
    if !output.status.success() {
        return vec![];
    }
    parse_nvidia(&String::from_utf8_lossy(&output.stdout))
}

fn parse_nvidia(output: &str) -> Vec<Sensor> {
    let mut sensors = Vec::new();
    for (index, line) in output.lines().enumerate() {
        let fields: Vec<_> = line.split(',').map(str::trim).collect();
        if fields.len() != 6 || fields[0].is_empty() {
            continue;
        }
        for (column, name, kind) in [
            (1, "GPU temperature", "Temperature"),
            (2, "Graphics clock", "Clock"),
            (3, "Memory clock", "Clock"),
            (4, "Fan duty (%)", "Load"),
            (5, "GPU power", "Power"),
        ] {
            if let Ok(value) = fields[column].parse::<f64>() {
                let sensor = Sensor {
                    id: format!("/nvidia/{index}/{column}"),
                    parent: format!("/nvidia/{index}"),
                    hardware: fields[0].into(),
                    name: name.into(),
                    kind: kind.into(),
                    value,
                };
                if valid_sensor(&sensor) {
                    sensors.push(sensor);
                }
            }
        }
    }
    sensors
}

#[tauri::command]
pub async fn get_hardware_sensors() -> Result<HardwareSnapshot, String> {
    let mut snapshot = HardwareSnapshot {
        sensors: vec![],
        battery: battery(),
        sources: vec![],
        thermal_throttling: None,
        notices: vec![],
    };
    #[cfg(windows)]
    {
        match lhm_sensors().await {
            Ok(sensors) if !sensors.is_empty() => {
                snapshot.sources.push("LibreHardwareMonitor WMI".into());
                snapshot.sensors = sensors;
            }
            _ => {
                snapshot.sensors = nvidia_sensors().await;
                if !snapshot.sensors.is_empty() {
                    snapshot.sources.push("NVIDIA SMI".into());
                }
                snapshot.notices.push("CPU and additional AMD/Intel sensors require an available hardware sensor provider.".into());
            }
        }
    }
    #[cfg(target_os = "linux")]
    {
        snapshot.sensors = linux_sensors();
        if !snapshot.sensors.is_empty() {
            snapshot.sources.push("Linux hwmon".into());
        } else {
            snapshot
                .notices
                .push("No readable Linux hwmon sensors were found.".into());
        }
    }
    #[cfg(not(any(windows, target_os = "linux")))]
    snapshot
        .notices
        .push("Detailed hardware sensor provider is unavailable on this platform.".into());
    snapshot.thermal_throttling = thermal_evidence(&snapshot.sensors);
    Ok(snapshot)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn parses_optional_nvidia_sensors() {
        let sensors = parse_nvidia("RTX, 60, 1800, 7000, N/A, 85.5\nGPU, NaN, N/A, N/A, N/A, N/A");
        assert_eq!(sensors.len(), 4);
        assert_eq!(thermal_evidence(&sensors), None);
    }
    #[test]
    fn throttling_requires_explicit_evidence() {
        let mut sensors = parse_nvidia("GPU, 99, N/A, N/A, N/A, N/A");
        assert_eq!(thermal_evidence(&sensors), None);
        sensors[0].name = "Thermal Throttling".into();
        assert_eq!(thermal_evidence(&sensors), Some(true));
        sensors[0].value = 0.0;
        assert_eq!(thermal_evidence(&sensors), Some(false));
    }
}
