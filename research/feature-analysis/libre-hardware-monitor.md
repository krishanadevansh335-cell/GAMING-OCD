# Feature Analysis: LibreHardwareMonitor (`LibreHardwareMonitor/LibreHardwareMonitor`)

- **Canonical URL:** `https://github.com/LibreHardwareMonitor/LibreHardwareMonitor`
- **Branch / Commit SHA:** `master` @ `9e2d677cefff5c614ecc38da88fbc447eb478e2a`
- **License:** `MPL-2.0` (`LICENSE`, `THIRD-PARTY-NOTICES.txt`)
- **Windows Classification:** `WINDOWS_NATIVE`
- **Integration Method:** `C. ADAPTED_IMPLEMENTATION` (optional isolated sidecar) / `E. RESEARCH_ONLY` for core

---

## 1. Repository Purpose & Architecture
.NET library (`LibreHardwareMonitorLib`) and desktop UI reading CPU, GPU, RAM, motherboard, storage SMART, fan, voltage, and power sensors.
- **`LibreHardwareMonitorLib/Hardware/`**: `Cpu/`, `Gpu/`, `Memory/`, `Motherboard/`, `Network/`, `PowerMonitor/`, `Psu/`, `Storage/`, `Battery/`, `Controller/`.

## 2. Execution Flow & Windows APIs
- Uses Win32 / WMI / NVAPI / AMD ADL for GPU & storage sensors, and **WinRing0 / PawnIO kernel driver** (`Ring0.cs`) for low-level MSR/SuperIO CPU temperatures, voltages, and fan RPMs.

## 3. Permissions, License & Known Limitations
- **Permissions:** Low-level CPU/motherboard/fan sensors require **Administrator privileges** to load the kernel driver; unprivileged runs only see subset sensors (NVIDIA GPU via NVAPI, battery, basic SMART).
- **Anti-Cheat Note:** Some kernel anti-cheats flag `WinRing0` drivers! Do **not** embed `WinRing0` in `GAMING-OCD`'s default always-on runtime.
- **License (`MPL-2.0`):** File-level weak copyleft. Keep in an optional separate helper process if ever used.

## 4. Integration Recommendation for GAMING-OCD
- Prefer **NVAPI** (GPU clocks/temp/power) + **Windows PDH/WMI** (CPU/RAM/disk) natively in Rust (`platform/windows`) for unprivileged, anti-cheat-safe telemetry. Treat `LibreHardwareMonitor` as an optional sensor sidecar only if users explicitly opt into motherboard/fan RPM telemetry.
