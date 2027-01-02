# Nuclear Architecture Analysis

- **Repository:** `https://github.com/nukeop/nuclear`
- **Inspected commit:** `3641366` (`player@1.59.1`, `src-tauri` v`1.20.0`)
- **License:** **`AGPL-3.0-only`** (`LICENSE` verified directly) — **STRICTLY REFERENCE ONLY. Zero code copied into ONYX (MIT).**

## Workspace & Stack
- Monorepo (`pnpm-workspace.yaml` + `turbo.json`): `packages/player`, `packages/plugin-sdk`, `packages/model`, `packages/ui`, `packages/hifi`, `packages/themes`, `packages/i18n`, `packages/docs`.
- Tauri 2 desktop backend (`packages/player/src-tauri/Cargo.toml`):
  - `tauri 2.12.7`, `sqlx 0.9` (SQLite + migrate), `axum 0.8`, `reqwest 0.13` (`json`, `cookies`, `stream`), `tokio 1` (`full`), `rmcp 3.12` (embedded MCP HTTP server), `discord-rich-presence 1.1.0`, `specta` / `tauri-specta`.
  - **No native Rust audio decoder (`cpal`/`symphonia`/`rodio`) in the inspected manifest.** Playback routes through `src/stream_server.rs` (local Axum HTTP proxy) and external tools (`src/ytdlp.rs`, `src/ytdlp_setup.rs`) into the frontend WebView `<audio>` pipeline.

## Key Modules (`packages/player/src-tauri/src/`)
| Area | Files | Notes |
| --- | --- | --- |
| Persistence | `db.rs` | SQLite via `sqlx` with migrations |
| Streaming proxy | `stream_server.rs`, `http.rs`, `net.rs` | Local HTTP streaming server for WebView playback |
| External sources | `ytdlp.rs`, `ytdlp_setup.rs`, `ytdlp_verify.rs` | External CLI orchestration (not adopted in ONYX) |
| Windows integration | `windows.rs`, `win_mixer.rs`, `discord.rs` | OS window/mixer helpers and Discord RPC |
| Media & queue | `playback.rs`, `queue.rs`, `now_playing.rs`, `repeat.rs`, `album_art.rs` | Queue, repeat, artwork caching, OS media controls (`linux.rs`, `macos.rs`, `windows.rs`) |
| Telemetry/history | `listening_time.rs`, `top_lists.rs` | Play history and ranking |
| Plugin model | `packages/plugin-sdk/` | Clean provider/plugin abstraction |

## Resource Profile (Source-Based Assessment)
- Higher baseline complexity & memory footprint than a native decoder due to WebView media decoding, embedded `rmcp` HTTP server, `discord-rich-presence`, and `yt-dlp` subprocesses.
- **Unverified runtime RSS/CPU:** Nuclear was not built or executed on this host.

## What ONYX Adopts / Rejects
- **Adopt (concept only, independent impl):** Modular provider capability model, SQLite-backed library/history, loopback Axum range proxy for authorized remote streams (e.g. Navidrome), OS media-control separation.
- **Reject:** AGPL-3.0 code, `yt-dlp` subprocess scraping, embedded MCP server (`rmcp`), extra `sqlx` runtime (ONYX already has `gcc-database`), `specta` RC dependencies.
