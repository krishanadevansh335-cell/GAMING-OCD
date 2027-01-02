# ONYX Music Engine Architecture

## Module Layout (No Crate Fragmentation)
- **`apps/desktop/src-tauri/src/commands/music_engine.rs`** — Lazy native playback core:
  - Single worker thread (`onyx-music`), initialized on first play (`OnceLock`).
  - Progressive 64 KiB `BufReader::with_capacity` + `rodio::Decoder` (`symphonia-all`).
  - Windows MMCSS (`avrt.dll` `"Pro Audio"`) guard active strictly during playback, reverted on pause/stop/drop.
  - Explicit output device selection (fails cleanly if missing; never silently reroutes).
  - Commands: `music_native_play`, `music_native_control` (`pause`/`resume`/`stop`/`seek`/`volume`/`mute`/`gaming_mode`), `music_native_outputs`, `music_native_status`, `music_list_providers`.
  - `ArtworkLruCache`: strictly bounded to **2 MiB** (`2 * 1024 * 1024` bytes) with LRU eviction.
  - Provider capability registry (`MusicProviderInfo`) declaring honest supported features.
- **`apps/desktop/src-tauri/src/commands/music.rs`** — Library scanner (`lofty 0.22`), SQLite persistence (`gcc-database`), Navidrome/OpenSubsonic client, OS `keyring` secret storage, loopback Axum Range proxy (`127.0.0.1:0`, constant-time session token).
- **`crates/gcc-database/src/lib.rs`** — Schema v6 tables (`music_folders`, `music_local_tracks`, `music_playlists`, `music_playlist_items`) + activity tracking.
- **`apps/desktop/src/components/music/`** — `MusicPlayback.tsx` (single persistent controller), `MusicPlayer.tsx` (compact/expanded UI), `GameMusicAutomation.tsx` (per-game rules).
- **`apps/desktop/src/pages/Audio/MusicPanel.tsx`** — Full library, playlists, favorites, recently/most played, Navidrome, per-game rules.
