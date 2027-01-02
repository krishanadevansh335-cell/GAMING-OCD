# Music Memory & CPU Optimization

## Implemented Controls (`music_engine.rs` & `music.rs`)
1. **Lazy worker initialization (`OnceLock`):** Zero background threads and zero audio device handles until the user plays a local track.
2. **Progressive streaming decode:** `BufReader::with_capacity(64 * 1024, file)` (`READ_BUFFER_BYTES = 65_536`) feeds `rodio::Decoder` (`symphonia-all`) without loading entire songs into RAM.
3. **Bounded in-memory artwork cache:** `ArtworkLruCache` strictly capped at **2 MiB** (`2 * 1024 * 1024` bytes) with LRU eviction; oversized entries are rejected instead of breaking the cap.
4. **Windows MMCSS `"Pro Audio"` guard:** `avrt.dll` thread priority boost is entered strictly during active playback and immediately dropped on pause, stop, track end, or shutdown.
5. **Idle zero-polling:** Worker blocks on `rx.recv()` when paused or stopped (~0% CPU).
6. **Gaming Performance Mode:** `music_native_control("gaming_mode", 1)` widens progress event emission from `500 ms` to `1000 ms`.
7. **Automatic resource release:** `OutputStream` and `Sink` drop immediately on `Stop`, track completion, or app exit (`shutdown()`).
8. **Zero extra runtimes:** No Electron, second Chromium instance, Node backend, Python, Java, or external music server.
