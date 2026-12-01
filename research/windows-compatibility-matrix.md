# Windows Compatibility Matrix

| Feature / Capability | Source Reference | Classification | Windows 11 Technology Required | Admin Required? | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Process Enumeration & Tree** | System Informer | `WINDOWS_NATIVE` | `CreateToolhelp32Snapshot`, `NtQuerySystemInformation` | No (same user) | Implemented in `platform/windows/src/process_freezer.rs`. |
| **Reversible Process Freeze** | System Informer (`phnt`) | `WINDOWS_NATIVE` | `NtSuspendProcess` / `NtResumeProcess` (`ntdll.dll`) | No (same user) | Implemented; protected whitelist prevents touching OS/AC/Discord/Steam. |
| **Process Priority** | Atlas / Playnite | `WINDOWS_NATIVE` | `SetPriorityClass(HIGH_PRIORITY_CLASS)` | No (same user) | Milestone 2A; never use `REALTIME_PRIORITY_CLASS`. |
| **Power Scheme Switching** | Atlas / optimizerDuck | `WINDOWS_NATIVE` | `PowerGetActiveScheme` / `PowerSetActiveScheme` (`powrprof.dll`) | Usually No | Milestone 2A; record prior GUID for crash recovery. |
| **GPU State & Telemetry** | LibreHardwareMonitor | `WINDOWS_NATIVE` | **NVAPI** (consumer GeForce RTX 4070) | No | Use NVAPI over NVML for laptop dGPUs. |
| **FPS & Frame-Time Capture** | Intel PresentMon | `WINDOWS_NATIVE` | Windows ETW via `PresentMon` / `PresentMonService` | Perf Log Users / Admin once | Milestone 3; zero DLL injection, anti-cheat safe. |
| **CPU/RAM/Disk Telemetry** | System Informer | `WINDOWS_NATIVE` | Windows PDH / `GlobalMemoryStatusEx` / `GetSystemTimes` | No | Zero kernel driver needed. |
| **Low-Level CPU/Fan Sensors** | LibreHardwareMonitor | `WINDOWS_ADAPTABLE` | Ring0 / PawnIO driver | **Yes** | Optional sidecar only; Ring0 drivers risk anti-cheat friction. |
| **Steam Library & Launch** | Playnite | `WINDOWS_NATIVE` | Registry `HKCU\Software\Valve\Steam`, VDF/ACF, `steam://` | No | Implemented in `crates/gcc-library` & `gcc-launcher`. |
| **Epic / GOG / Amazon** | Heroic | `CROSS_PLATFORM` | External CLIs (`legendary`, `gogdl`, `nile`) + JSON | No | Subprocess adapter; avoids `GPL-3.0` taint. |
| **Per-App Audio & Devices** | Mumble | `WINDOWS_REIMPLEMENT` | Windows Core Audio WASAPI (`IAudioSessionManager2`) | No | Direct Win32 COM in Rust. |
| **Recording / Streaming** | OBS Studio | `CROSS_PLATFORM` | `obs-websocket` v5 (`ws://127.0.0.1:4455`) | No | Clean WebSocket IPC. |
| **Companion App Install** | WinGet CLI | `WINDOWS_NATIVE` | `winget.exe` subprocess | Per-installer UAC | Optional companion manager. |
| **Global Hotkeys** | PowerToys / AutoHotkey | `WINDOWS_REIMPLEMENT` | Win32 `RegisterHotKey` / Tauri shortcut | No | Avoid `WH_KEYBOARD_LL` / `SendInput` macros (AC risk). |
| **RGB Control** | OpenRGB | `CROSS_PLATFORM` | OpenRGB TCP SDK (`127.0.0.1:6742`) | No (daemon handles it) | Strictly optional. |
| **Wine / Gamescope / Atomic OS** | Bazzite / Bottles | `LINUX_ONLY` | N/A on Windows (`platform/linux` later) | N/A | Never mix into `platform/windows`. |
