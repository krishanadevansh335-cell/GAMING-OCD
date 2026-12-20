# Windows Feature-Equivalence Matrix (Bazzite & Mumble)

| Bazzite / Mumble Capability | Classification | Windows 11 Implementation | Evidence / Notes |
| :--- | :--- | :--- | :--- |
| Full-screen gaming session | `WINDOWS_NATIVE` | Tauri 2 React fullscreen UI (`apps/desktop`) + borderless windowing | Preserves `explorer.exe` |
| Gaming launcher | `WINDOWS_NATIVE` | Tauri 2 + React + `gcc-library` Steam scanner | Implemented |
| GameMode | `WINDOWS_ADAPTABLE` | `NtSuspendProcess` + `PowerSetActiveScheme` + `SetPriorityClass` | Freezer implemented; Power M2 |
| MangoHud | `WINDOWS_ADAPTABLE` | Intel **PresentMon** (ETW) + **NVAPI** + Windows PDH | Planned M3 (`gcc-telemetry`) |
| Gamescope | `WINDOWS_REIMPLEMENT` | Borderless fullscreen + DXGI/DisplayConfig APIs | Do not replace `explorer.exe` |
| rpm-ostree rollback | `RESEARCH_ONLY` | Windows Restore Points (OS) + GCC lockfile/snapshots (App) | App recovery implemented |
| systemd services | `WINDOWS_REIMPLEMENT` | Windows Service Control Manager (narrow, reversible) | Avoid blind service killing |
| PipeWire | `WINDOWS_NATIVE` | **WASAPI** / Core Audio (`IMMDeviceEnumerator`) | Phase 7 (`platform/windows/src/audio.rs`) |
| WirePlumber | `WINDOWS_REIMPLEMENT` | Windows Core Audio session/endpoint management | Phase 7+ |
| Linux NVIDIA drivers | `WINDOWS_NATIVE` | NVIDIA Windows WDDM driver + **NVAPI** | Never auto-install drivers |
| DXVK | `WINDOWS_NATIVE` | Native Direct3D 9/11/12 & Vulkan on Windows | No translation needed |
| Proton | `WINDOWS_NATIVE` | Native Windows execution; no Proton needed | Linux-only (`platform/linux`) |
| Mumble audio | `WINDOWS_EXISTING_PROJECT` | Mumble native `WASAPI.cpp` (`src/mumble/`) | Launch & protect `mumble.exe` |
| Mumble voice processing | `WINDOWS_EXISTING_PROJECT` | Mumble `AudioPreprocessor.cpp` (Opus/SpeexDSP/RNNoise) | Delegated to Mumble client |
| Mumble push-to-talk | `WINDOWS_EXISTING_PROJECT` | Mumble `GlobalShortcut_win.cpp` (Windows hooks) | Handled by Mumble; `RegisterHotKey` for GCC |
| Mumble networking | `WINDOWS_EXISTING_PROJECT` | Mumble TLS + OCB2-AES128 UDP (`ServerHandler`) | Delegated to Mumble client |
