# Music Database Design

Reuses ONYX's existing SQLite database (`crates/gcc-database/src/lib.rs`, schema **v6**) — zero duplicate DB engines.

## Tables
- `music_folders` — registered local library roots (references only; audio files are never duplicated).
- `music_local_tracks` — indexed metadata (`title`, `artist`, `album`, `duration_ms`, `format`, file path validated within registered roots).
- `music_playlists` — user-created custom playlists.
- `music_playlist_items` — ordered track references (`local` or `navidrome`).
- Music activity tracking (`music_activity_list` / `music_activity_record`) — favorites, play counts, and last-played timestamps.

## Safety & Bounds
- Scan depth capped (`MAX_SCAN_DEPTH = 6`) and library cap (`MAX_SCAN_TRACKS = 10_000`).
- Supported extensions: `mp3`, `flac`, `ogg`, `opus`, `m4a`, `wav`, `aac`, `webm`.
- Path traversal prevented via root containment checks in `local_track_path`.
