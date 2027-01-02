# Audio Engine Comparison: Nuclear vs Mystify vs ONYX

| Category | Nuclear (`3641366`) | Mystify (`825476b`) | ONYX Music Engine (Recommended & Implemented) |
| --- | --- | --- | --- |
| **License** | `AGPL-3.0-only` | `MIT` | `MIT` (independent impl) |
| **Audio engine** | WebView `<audio>` via Axum `stream_server.rs` | Native Rust (`cpal 0.18`) | **Hybrid:** Native Rust (`rodio 0.20.1` / `cpal`) for local files + existing loopback Axum proxy for authorized remote streams (Navidrome) |
| **Decoder** | WebView codecs and source resolution | `symphonia 0.5.4` + `claxon` + `lewton` + `rusty_mp3` | `symphonia` via `rodio` for MP3, FLAC, WAV, Ogg Vorbis, AAC and M4A. Opus is unverified. |
| **Memory strategy** | Higher (WebView + HTTP + MCP) | Lean native streaming | **Lazy init**, 0 threads until first play, 64 KiB `BufReader`, **2 MiB bounded LRU artwork cache**, immediate `OutputStream` drop on stop |
| **CPU strategy** | Event-loop + WebView decode | Dedicated thread + MMCSS + `Condvar` | Blocking `rx.recv()` when idle/paused (~0% CPU), **Windows MMCSS `"Pro Audio"`** while playing, Gaming Mode lowers progress emit to 1 Hz |
| **Thread management** | Multi-runtime + external CLIs | Dedicated audio thread | **1 lazy worker thread (`onyx-music`)**, spawned only on first local play, joined/dropped on shutdown |
| **Music providers** | Plugin SDK + `yt-dlp` | Core + streaming protocol | Capability-declared registry (`local`, `navidrome`, future `spotify`, `youtube_music`, `jellyfin`, `internet_radio`, `system_media`) |
| **Playback queue** | SQLite + frontend store | Native queue | Zustand `useMusicStore` + serialized native command queue |
| **Metadata** | Backend tags + DB | `mystify-core/src/tags.rs` | `lofty 0.22` + existing `gcc-database` SQLite schema v6 |
| **Artwork caching** | Disk + cache module | Core cache | **2 MiB bounded in-memory LRU** (`music_engine.rs`) + on-demand `lofty` extraction |
| **Cross-platform** | Win / macOS / Linux | Win / macOS / Linux | Windows 11 primary (MMCSS) + Bazzite/Linux (`cpal` ALSA/PipeWire ready, live Bazzite test pending) |

## Decision Summary
- **Use `rodio 0.20.1` (`symphonia-all`) + `lofty 0.22` + existing `gcc-database` SQLite**. Rodio and Lofty are new Cargo dependencies.
- **Add Windows MMCSS `"Pro Audio"`** thread protection (inspired by Mystify `playback.rs`), **2 MiB bounded artwork LRU**, **64 KiB fixed progressive buffer**, **Mute & Gaming Mode**, **live engine telemetry command**, and **provider capability registry** (inspired by Nuclear's modular provider model).
