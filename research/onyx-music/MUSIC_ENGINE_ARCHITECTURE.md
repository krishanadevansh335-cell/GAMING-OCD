# Music engine architecture

`apps/desktop/src-tauri/src/commands/music_engine.rs` starts a worker lazily. It opens a local library file, creates a progressive rodio decoder and a CPAL output stream, and emits progress while playing. Pause blocks the command worker until another command arrives. Stop drops the stream and sink. Shutdown signals the worker.

`MusicPlayback.tsx` serializes commands, handles native progress and retains the existing WebView path for Navidrome. `useMusicStore.ts` owns the queue. `GameMusicAutomation.tsx` applies opt-in per-game playlists for tracked sessions.

Local output selection applies to the next track. System media sessions are handled by the SMTC/MPRIS adapter in `system_media.rs`. Automatic output-device recovery and gapless playback remain future work.
