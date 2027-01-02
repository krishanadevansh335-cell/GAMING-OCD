# Music Security & Licenses

## Reference Repositories Investigated
| Repository | Commit | License | Policy |
| --- | --- | --- | --- |
| `nukeop/nuclear` | `3641366` | **`AGPL-3.0-only`** | Reference only — **zero code copied** |
| `Angelydapeely56/Mystify` | `825476b` | **`MIT`** | Concept reference (MMCSS pattern independently implemented) |

## Production Dependencies
- `rodio 0.20.1` (`symphonia-all`) — MIT / Apache-2.0
- `lofty 0.22` — MIT / Apache-2.0
- Rodio and Lofty were added to the desktop manifest. Their transitive dependencies are recorded in Cargo.lock.
- `axum 0.8` — MIT
- `keyring 3.6` — MIT / Apache-2.0

## Security Posture
- Navidrome credentials stored exclusively in OS native credential storage (`keyring`, service `gaming-ocd-navidrome`), never logged or written to plaintext JSON.
- Loopback Axum audio/cover proxy binds strictly to `127.0.0.1:0` with a constant-time session token.
- No DRM bypass, no scraping CLIs (`yt-dlp`), no credential extraction, no elevated privileges.
- Local track paths validated to stay inside user-selected music folders.
