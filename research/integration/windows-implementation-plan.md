# Windows Implementation Plan (Primary Platform: Windows 11)

## Current Verified Baseline (Milestone 1 Complete in Code)
- `platform/windows`: `ProcessFreezer` (`NtSuspendProcess`/`NtResumeProcess` via `ntdll.dll`), `GameModeConfig` (`%LOCALAPPDATA%\gaming-ocd\config.json` with Discord & Steam protected in `keep_running`), crash-recovery lockfile (`suspended_session.lock`).
- `crates/gcc-library`: Native Rust Steam registry + `libraryfolders.vdf` + `appmanifest_*.acf` scanner + `discover_game_executables()`.
- `crates/gcc-game-mode` & `crates/gcc-launcher`: Handoff-aware `WaitForSingleObject` PID watcher and `steam://rungameid/<appid>` launcher.

## Milestone 2 — Power & GPU Profile Automation (`platform/windows` + `gcc-game-mode`)
1. **Power Scheme Switching:** Capture current active GUID via `PowerGetActiveScheme`; switch to High/Ultimate Performance (`PowerSetActiveScheme`) on game launch; persist prior GUID in recovery journal; restore automatically in `watch_pid_with_handoff` on exit.
2. **Game Priority Class:** Call `SetPriorityClass(hProcess, HIGH_PRIORITY_CLASS)` on the detected game PID (cheap, reversible, safe).
3. **NVAPI dGPU Performance State:** Use NVIDIA's consumer **NVAPI** (not datacenter NVML) to set maximum performance power preference for the session on the RTX 4070 Laptop GPU and revert on exit.

## Milestone 3 — Honest Measurement (`gcc-telemetry`)
1. **PresentMon Integration:** Spawn `PresentMon` (`MIT`) targeting the active game PID to record ETW frame presentation times, average FPS, 1% low, and 0.1% low (following CapFrameX's percentile math).
2. **Before/After Comparison:** Store baseline vs Game-Mode-enabled captures in SQLite (`gcc-database`) so the UI reports measured deltas rather than promises.
3. **Lightweight Sensors:** Read GPU temp/clocks via NVAPI and CPU/RAM via Windows PDH without requiring an always-on Ring0 driver.

## Milestone 4 — Fullscreen Tile Launcher & SQLite Persistence (`apps/desktop` + `gcc-database`)
1. **SQLite (`rusqlite`):** Persist `GameEntry` metadata, playtime, last played, per-game launch args, and benchmark history.
2. **Controller-First Tile UI:** Gamepad navigation across Library, Home, Performance, and Settings.
