# Mystify Architecture Analysis

- **Repository:** `https://github.com/Angelydapeely56/Mystify`
- **Inspected commit:** `825476b` (`v0.10.6`)
- **License:** **`MIT`** (`LICENSE` verified directly; third-party fonts noted in `THIRD_PARTY_LICENSES.md`).

## Workspace & Stack
Five focused Rust crates (`Cargo.toml`):
- `crates/mystify-proto` — protocol types
- `crates/mystify-core` — auth, cache, catalog, local files, lyrics, playlists, tags, DPAPI/keychain
- `crates/mystify-audio` — pure native Rust audio engine & DSP
- `crates/mystify-player` — playback orchestration
- `crates/mystify` — app shell

Release profile optimizations (`Cargo.toml`):
- `opt-level = "s"`, `lto = "fat"`, `codegen-units = 1`, `panic = "abort"`, `strip = "symbols"`, with `opt-level = 3` overrides on hot audio/DSP/crypto crates (`mystify-audio`, `ring`, `flate2`, `image`, `lewton`).

## Native Audio Pipeline (`crates/mystify-audio/`)
- **Dependencies (`Cargo.toml`):** `cpal 0.18`, `symphonia 0.5.4` (`aac`, `alac`, `flac`, `isomp4`, `mp3`, `ogg`, `pcm`, `vorbis`, `wav`), `claxon 0.4`, `lewton 0.10`, `rusty_mp3 1.8.1`, plus `pulseaudio 0.3` on Linux.
- **Files:** `playback.rs`, `local.rs`, `mp3.rs`, `flac.rs`, `ogg.rs`, `growing.rs`, `eq.rs`, `loudness.rs`, `mix.rs`, `spectrum.rs`, `pulse.rs`, `text.rs`.
- **Windows Gaming-Safe Threading (`playback.rs`):**
  - Registers the Windows audio output thread with **MMCSS (`avrt.dll` → `AvSetMmThreadCharacteristicsW("Pro Audio")`)** so heavy CPU/disk load during gaming does not starve the audio callback.
  - Uses lock-free atomics (`AtomicBool`, `AtomicU32`, `AtomicU64`) and `Condvar` sleeping for near-zero idle CPU.
  - Explicit output protection flag (`PROTECT_OUTPUT`) prevents silently blasting default speakers if a selected device disappears.

## Resource Profile (Source-Based Assessment)
- Lean native pipeline: no WebView audio decoder, no Node/Python backend, no external server required for local files.
- **Unverified runtime RSS/CPU:** Mystify was not built or executed on this host.

## What ONYX Adopts / Rejects
- **Adopt (MIT-compatible pattern, independent impl):** Windows **MMCSS `"Pro Audio"`** thread priority registration while playing, atomic/channel-driven single worker thread, fixed-size progressive buffered decoding, explicit missing-device error instead of silently switching speakers, `Condvar`/blocking `recv()` when paused/idle.
- **Reject:** Separate duplicate codecs (`claxon`, `lewton`, `rusty_mp3`) and patched `vendor/symphonia-codec-vorbis` — ONYX already uses `rodio 0.20.1` (`symphonia-all`) cleanly.
