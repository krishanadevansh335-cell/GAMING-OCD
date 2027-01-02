# Music Performance Benchmarks

> Honest reporting rule: only directly measured values are marked **MEASURED**; runtime RSS/CPU numbers that require an interactive desktop playback session with real audio files are marked **PENDING**.

## Measured Engineering Bounds & Test Results
| Metric | Value | Source |
| --- | --- | --- |
| Read buffer size | **64 KiB** (`65,536` bytes) | **MEASURED** constant (`READ_BUFFER_BYTES`) |
| Artwork LRU cache cap | **2 MiB** (`2,097,152` bytes) | **MEASURED** & unit-tested (`artwork_lru_cache_enforces_strict_byte_limit`) |
| Worker threads when disabled | **0** | **SOURCE-VERIFIED** (`OnceLock` lazy spawn) |
| Worker threads during playback | **1** (`onyx-music`) | **SOURCE-VERIFIED** (`std::thread::Builder`) |
| Idle / paused polling overhead | **0 Hz** (blocks on `rx.recv()`) | **SOURCE-VERIFIED** |
| Progress emit cadence (Normal / Gaming Mode) | **2 Hz** (500 ms) / **1 Hz** (1000 ms) | **SOURCE-VERIFIED** |
| New Cargo / npm dependencies added | **0** | **VERIFIED** |

## Pending Interactive Benchmarks (Requires Live Desktop + Audio Files)
- Incremental RSS delta: idle vs MP3 vs FLAC vs 10,000-track scan vs concurrent gameplay/voice chat.
- Active playback CPU% & Game FPS delta via PresentMon ETW capture.
- Cold-start time to first PCM sample (< 500 ms target) on real hardware.
- Nuclear & Mystify runtime RSS/CPU (not built or executed on this host).
