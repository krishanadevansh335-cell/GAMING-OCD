# GAMING-OCD feature status from source

## Scope

Baseline is `main` at `4c292ef77d409d87c355eeb442357189afee05d0`. “Current working tree” means the uncommitted source present during this audit. It is not a release snapshot. These statuses indicate implementation evidence, not successful runtime behavior. No Windows/Bazzite hardware validation was performed for this matrix.

| Feature | Baseline source status | Current working-tree source status | Evidence and qualification |
|---|---|---|---|
| Steam game discovery | Implemented | Implemented | `crates/gcc-library/src/lib.rs`: `SteamScanner` parses Steam library roots, `libraryfolders.vdf`, and `appmanifest_*.acf`; runtime path coverage still needs testing. |
| Epic Games discovery | Implemented | Implemented | `crates/gcc-library/src/stores.rs`: `EpicScanner` reads Epic `.item` manifests on Windows. Linux returns an empty list; this is not cross-platform discovery. |
| Heroic Epic/GOG discovery | Implemented | Implemented | `HeroicScanner` reads Legendary installed JSON and GOG installed/library cache under Windows and Linux config roots. It depends on those local file formats and existing install directories. |
| Game search and filters | Implemented | Implemented | `apps/desktop/src/pages/Library/LibraryPage.tsx`: in-memory title search, store/favorites filter and A–Z/Z–A sort. |
| Persistent favourites | Implemented | Implemented, frontend-local | `LibraryPage.tsx` stores IDs in browser `localStorage`. The SQLite schema has a favorite column, but the UI does not persist favorite toggles through the database API. |
| Store-client game launching | Implemented, with duplicate Home/Library paths | Implemented through one UI launch command | `apps/desktop/src-tauri/src/commands/games.rs`: `launch_game_by_id` handles executable launch and store URI handoff. Handoff returns `pid: 0` plus a status message; it does not prove a game process started. Actual store/game launches need live validation. |
| CPU and RAM monitoring | Implemented | Implemented | `commands/performance.rs`: Windows system-time/memory APIs and Linux `/proc/stat` + `/proc/meminfo`; `LivePerformance.tsx` polls at 1.5 seconds. First CPU sample is unavailable. Sampling overhead and values have not been hardware-validated. |
| System power profiles | Implemented in source | Implemented in source | `commands/performance.rs`: Windows `powercfg` and Linux `powerprofilesctl` list/set paths, surfaced by `LivePerformance.tsx`. Availability and command output parsing need Windows/Bazzite runtime checks. |
| Application memory cleanup | Implemented in source | Implemented in source | `reduce_app_memory` trims the GCC process working set on Windows or calls `malloc_trim` on GNU Linux. The UI separately detects and launches installed Mem Reduct with `-clean`. Neither action proves improved game FPS; Mem Reduct changes system memory state and may require user/admin approval. |
| Voice rooms | Partial | Partial, not production-secure | `services/roomClient.ts` implements WebRTC audio and signaling; `commands/rooms.rs` implements an in-process relay and invite codes. Signaling lacks authenticated short-lived membership and transport protection; do not expose as a public service. |
| Screen sharing | Partial | Partial | `RoomClient.shareScreen` uses `getDisplayMedia` and WebRTC tracks. Runtime permissions, cross-platform capture, TURN/NAT traversal and sustained quality are unverified. |
| Screen recording | Partial | Partial | `useRecordingStore.ts` uses `getDisplayMedia`, `MediaRecorder`, mixed display/microphone tracks and chunk writes through `commands/recording.rs`. Codec, game capture, audio sync, crash recovery and performance are not established. |
| Windows Game Mode | Implemented, needs safety testing | Implemented with automatic suspension disabled; still needs safety testing | `crates/gcc-game-mode`, `platform/windows/src/process_freezer.rs`, and `commands/games.rs` contain process/session and recovery code. Source presence is not evidence of reliable recovery across crashes, PID reuse or Windows versions. |
| OBS integration | Partial | Partial | `commands/streaming.rs` detects a default OBS install and opens OBS with `--startstreaming` / `--startrecording`. It does not implement authenticated OBS WebSocket control or verify recording/stream state. |
| GPU and temperature monitoring | Scaffolding | Scaffolding | `crates/gcc-telemetry` contains metric types; no verified live GPU/temperature collector is wired into `LivePerformance.tsx`. |
| ProtonDB compatibility | Not implemented | Not implemented | `CompatibilityPage.tsx` currently displays Unknown with no source. No ProtonDB request/provider or cache is wired. |
| Anti-cheat compatibility | Hardcoded claims in baseline UI | Removed; displays Unknown | Baseline `CompatibilityPage.tsx` showed “Proton Platinum” and “Easy Anti-Cheat Linux Ready” for every game without evidence. Current working-tree page removes these claims and shows Unknown. |
| Dual-boot switching | Not implemented | Not implemented | `gcc-routing` `FallbackRouter::schedule_reboot` always returns “Boot manager integration pending initialization”; the Linux adapter is a stub. No boot settings should be changed during research. |
| Gamepad navigation | Not implemented | Not implemented | Gamepad icons are visual only; no controller input/navigation path is present in the desktop UI. |
| Persistent game database | Not implemented (stub only) | Partial implementation, integration/build unverified | Baseline `gcc-database` was an empty `LocalDatabase` returning `vec![]`. Current `gcc-database/src/lib.rs` defines SQLite schema/upserts and `list_games` syncs scans to app-data DB, but listing still scans live each time, database errors fall back to memory, `get_all_games` is not used by the command, and favorite changes are not written through it. |

## Reading the statuses

- “Implemented” means there is a source path for the behavior. It does not mean every platform, install layout, permissions case or live game has been tested.
- The supplied status “anti-cheat compatibility — hardcoded” matches the baseline snapshot; the current uncommitted page has corrected that to Unknown.
- The supplied “persistent game database — not implemented” matches the baseline snapshot. The current working tree has a real SQLite schema and scan-sync path, so “partial implementation, integration/build unverified” is more accurate.
- Do not present GPU/temperature, ProtonDB, dual boot, gamepad navigation, production-secure rooms, or OBS state control as supported based on the current source.
