# Music Provider Architecture

Exposed via Tauri command `music_list_providers` (`apps/desktop/src-tauri/src/commands/music_engine.rs`).

| Provider | Status | Offline | Seeking | Playlists | Auth |
| --- | --- | --- | --- | --- | --- |
| `local` — Local Library | **ready** | Yes | Yes | Yes | No |
| `navidrome` — Navidrome / OpenSubsonic | **ready** | No | Yes | Yes | Yes (OS keyring) |
| `spotify` — Official OAuth / Web Playback SDK | planned | No | No | No | Yes |
| `internet_radio` — Authorized streams | planned | No | No | No | No |
| `system_media` — Windows SMTC / Linux MPRIS | platform integration | Yes | Yes | No | No |

Planned providers declare `available: false` and `capabilities.playback: false` so the UI never presents unavailable functionality as operational. Provider failures are isolated and never interrupt game launching, telemetry, or voice chat.

System media controls publish ONYX playback and can control external sessions. They do not provide audio streams.
