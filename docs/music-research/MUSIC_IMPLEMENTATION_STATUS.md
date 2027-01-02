# Music Implementation Status

## Implemented & Verified
- Lazy single-thread native Rust playback engine (`music_engine.rs`) using `rodio 0.20.1` (`symphonia-all`) + `lofty 0.22`.
- 64 KiB fixed progressive decoding buffer (`READ_BUFFER_BYTES`).
- Windows MMCSS (`avrt.dll` `"Pro Audio"`) thread priority guard while playing, released on pause/stop/drop.
- Explicit output device selection (`music_native_outputs`) with clean error if missing.
- `Mute`, `Seek` (bounds-validated), `Volume`, `Pause`, `Resume`, `Stop`, and **`Gaming Mode`** (`music_native_control`).
- Honest live engine telemetry (`music_native_status`).
- Bounded **2 MiB LRU artwork cache** wired into `music_local_artwork`.
- Honest provider capability registry (`music_list_providers`).
- Local library scanner, SQLite v6 persistence, playlists, favorites, recently/most played, Navidrome/OpenSubsonic client, keyring secret storage, loopback Axum range proxy.
- Persistent playback controller (`MusicPlayback.tsx`), compact/expanded player (`MusicPlayer.tsx`), Home floating Music mini-pill, full Audio Studio `MusicPanel.tsx`, and per-game automation (`GameMusicAutomation.tsx`).
- Windows SMTC and Linux MPRIS adapters, explicit external-session discovery and transport controls, and opt-in focused-window controller shortcuts.

## Pending Live / Platform Verification
- Live Bazzite Linux audio output (PipeWire/ALSA) and MPRIS operation. The adapter was compile-checked in a portable harness.
- Physical media keys and controller shortcuts. Windows SMTC metadata/artwork publication and external-session discovery passed smoke tests.
- Official OAuth integrations for Spotify, Jellyfin, YouTube Music, and Internet Radio streams.
- Live hardware RSS/CPU profiling with 10,000-track library + game + voice coexistence.

## Additional implementation and verification

- Local M3U text import/export, duplicate candidate review, last-session resume, optional voice ducking and gaming-mode UI integration are available.
- The MMCSS guard applies to the ONYX worker thread. Rodio/CPAL owns the audio output callback thread.
- Windows debug idle measurements and their limitations are recorded in [MUSIC_PERFORMANCE_BENCHMARKS.md](../../research/onyx-music/MUSIC_PERFORMANCE_BENCHMARKS.md).
- Automatic device reconnection, native remote streaming and synchronized lyrics remain incomplete.
