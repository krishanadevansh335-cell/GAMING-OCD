# Rejected Dependencies & Integration Paths

| Candidate | Reason Rejected | Safe Alternative |
| :--- | :--- | :--- |
| **AutoHotkey** (`GPL-2.0`) | `GPL-2.0` copyleft + `WH_KEYBOARD_LL` / `SendInput` macro hooks trigger anti-cheat scrutiny | Native Win32 `RegisterHotKey` / Tauri shortcut plugin |
| **System Informer Kernel Driver (`KSystemInformer`)** | Kernel drivers require EV signing and create anti-cheat/BSOD risks | User-mode Win32/NT APIs (`CreateToolhelp32Snapshot`, `NtSuspendProcess`) |
| **LibreHardwareMonitor Ring0 (`WinRing0`)** | Kernel driver flagged by anti-cheats and requires always-admin | NVAPI (GPU) + Windows PDH/WMI (CPU/RAM); optional sidecar only |
| **Atlas OS Playbooks** (`GPL-3.0`) | OS-wide persistent mutation & `GPL-3.0` | Session-scoped reversible Game Mode in `platform/windows` |
| **optimizerDuck C#/.NET 10** (`GPL-3.0`) | Pulls .NET 10 + WPF + `GPL-3.0` | Independent Rust risk-rated recovery journal |
| **Heroic Electron Source** (`GPL-3.0`) | Pulls Electron + `GPL-3.0` | Subprocess CLI / JSON adapter (`legendary`, `gogdl`, `nile`) |
| **OBS `libobs` / OpenRGB C++** (`GPL-2.0`) | `GPL-2.0` linking taint | `obs-websocket` v5 (`4455`) & OpenRGB TCP SDK (`6742`) |
| **Mumble `murmur` & `overlay_winx64`** | Unjustified hosted VoIP + DLL injection anti-cheat ban risk | Protect Discord/Mumble in `keep_running`; zero DLL injection |
| **NVML** (for laptop dGPU tuning) | Built for datacenter/Tesla cards | **NVAPI** (NVIDIA public consumer GPU API) |
