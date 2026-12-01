# Architecture Comparison

## 1. Optimization & System Management Models
| Aspect | Atlas OS (`GPL-3.0`) | optimizerDuck (`GPL-3.0`) | winutil (`MIT`) | **GAMING-OCD Target (Windows-First)** |
| :--- | :--- | :--- | :--- | :--- |
| **Scope** | Whole-OS persistent playbook | Persistent categorized tweaker | PowerShell utility + winget | **Session-scoped reversible Game Mode** |
| **Stack** | AME Playbook + Rust `gpui` | C# .NET 10 WPF | PowerShell + XAML | **Tauri 2 + React + Rust (`platform/windows`)** |
| **Reversibility** | Toggle scripts | Pre-mutation backups | Undo scripts per tweak | **Lockfile + automatic PID-exit restoration** |
| **Privilege** | Admin / TrustedInstaller | Always-Admin (`app.manifest`) | Admin PowerShell | **Unprivileged by default; scoped elevation only when required** |

## 2. Game Library & Launcher Models
| Aspect | Playnite (`MIT`) | Heroic (`GPL-3.0`) | **GAMING-OCD Target** |
| :--- | :--- | :--- | :--- |
| **Storefront Strategy** | C# `LibraryPlugin` SDK | Subprocess CLI runners (`legendary`, `gogdl`, `nile`) | **Native Rust Steam VDF/ACF scanner + optional CLI adapters (`legendary`/`gogdl`)** |
| **Process Tracking** | `PlayController` process tree | Child spawn + playtime timer | **Install-dir exe discovery + `WaitForSingleObject` handoff watcher** |
| **Local Storage** | LiteDB | `electron-store` JSON | **SQLite (`gcc-database`)** |

## 3. Telemetry & Frame-Time Measurement
- **PresentMon (`MIT`):** Industry-standard Windows ETW frame presentation capture (`PresentMon` CLI / `PresentMonAPI2`). Directly solves Milestone 3 honest before/after FPS & 1% low measurement.
- **CapFrameX (`MIT`):** Demonstrates how to aggregate PresentMon ETW frames into 1% low, 0.1% low, and stutter/frame-time graphs.
- **LibreHardwareMonitor (`MPL-2.0`):** Provides CPU/GPU temps, clocks, and fan speeds via Ring0 driver (optional elevated sidecar); on RTX 4070 laptops, **NVAPI** already covers GPU clocks/temps/power state without Ring0 driver complexity.
