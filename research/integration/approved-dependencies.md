# Approved Dependencies & Official Integrations

| Dependency / Integration | Version / Channel | License | Target Crate / Layer | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `tauri` + `tauri-plugin-opener` | `2.0` | `MIT OR Apache-2.0` | `apps/desktop/src-tauri` | Desktop shell & typed IPC |
| `serde` / `serde_json` / `thiserror` / `anyhow` / `tokio` / `tracing` | Workspace pinned | `MIT OR Apache-2.0` | All `crates/*` | Core serialization, async, logging |
| `windows` (selective Win32 features) | `0.58+` / `0.62` | `MIT OR Apache-2.0` | `platform/windows` | Power schemes, `SetPriorityClass`, PDH, Core Audio |
| `rusqlite` (`bundled` SQLite) | `0.32+` | `MIT` | `gcc-database` | Local game library, playtime & telemetry history |
| `PresentMon` (CLI / `PresentMonService`) | Release binary / `MIT` | `MIT` | `gcc-telemetry` | Milestone 3 ETW FPS, 1% low & frame-time capture |
| `obs-websocket` (OBS v5 protocol) | `ws://127.0.0.1:4455` | Clean IPC boundary | `apps/desktop` / Streaming | Recording, replay buffer & stream status |
| `winget.exe` (Windows Package Manager) | System CLI | `MIT` | Optional companion | Installing optional tools (OBS, PresentMon, etc.) |
