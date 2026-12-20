# Feature Catalog & Engine Mapping

| Feature | Source Reference | Target GCC Engine / Subsystem | Implementation Mechanism |
| :--- | :--- | :--- | :--- |
| **Steam VDF/ACF Discovery** | Playnite, Heroic | `gcc-library` | Native Rust registry + VDF/ACF parser (already implemented in Milestone 1) |
| **Epic / GOG / Amazon Discovery** | Heroic | `gcc-library` / `gcc-launcher` | Read Heroic/Legendary/gogdl manifests or invoke CLI subprocesses |
| **Handoff-Aware PID Session Tracking** | Playnite (`PlayController`) | `gcc-game-mode` / `gcc-launcher` | `WaitForSingleObject` + 2s sibling-exe handoff check (implemented) |
| **Reversible Process Suspension** | Custom NTAPI design | `platform/windows` (`ProcessFreezer`) | `NtSuspendProcess` / `NtResumeProcess` + `%LOCALAPPDATA%\gaming-ocd\config.json` |
| **Power Plan & Process Priority** | Atlas, optimizerDuck | `platform/windows` / `gcc-game-mode` | `PowerSetActiveScheme` + `SetPriorityClass(HIGH_PRIORITY_CLASS)` + prior-state journal |
| **GPU Performance State** | NVIDIA Consumer APIs | `platform/windows` | **NVAPI** max-performance state for session, reverted on exit |
| **FPS, 1% Low & Frame-Time Capture** | PresentMon, CapFrameX | `gcc-telemetry` | `PresentMon` ETW capture + percentile aggregator |
| **Hardware Sensors (Temps/Clocks)** | LibreHardwareMonitor, NVAPI | `gcc-telemetry` | NVAPI + Windows PDH/WMI (optional elevated sensor helper later) |
| **Crash Recovery Journal** | optimizerDuck, Bottles (`fvs`) | `gcc-recovery` / `platform/windows` | `suspended_session.lock` + power/NVAPI state journal |
| **Per-App Audio & Device Switching** | EarTrumpet (ref), Mumble (ref) | `platform/windows` + Audio Page | Direct Win32 Core Audio COM (`IAudioSessionManager2`), zero EarTrumpet code |
| **OBS Recording/Streaming Control** | OBS Studio | Streaming Page | `obs-websocket` v5 (`ws://localhost:4455`) |
| **Anti-Cheat & Compatibility DB** | Heroic (`anticheat/`), Proton | `gcc-compatibility` + `data/` | Local JSON/SQLite evidence records with expiration |
| **Linux / Bazzite Secondary Adapter** | Bazzite, MangoHud, Feral GameMode | `platform/linux` + `gcc-routing` | `gamemoded` D-Bus, `gamescope`, `mangohud`, `grub2-reboot`/`bootc` |
