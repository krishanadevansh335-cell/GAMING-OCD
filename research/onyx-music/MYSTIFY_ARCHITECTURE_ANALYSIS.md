# Mystify architecture

Reference: https://github.com/Angelydapeely56/Mystify
Commit: 825476b36dd9115a963ce6c726add27fe5584a56
Workspace version: 0.10.6. Root license: MIT. Third-party notices: THIRD_PARTY_LICENSES.md.

## Playback flow

- `crates/mystify-player/src/engine.rs` owns command reception, loader, pending seek, output and playback state.
- `crates/mystify-player/src/queue.rs` contains the independent queue/context state machine.
- `crates/mystify-audio/src/playback.rs` implements CPAL output and platform-specific scheduling and device handling.
- `crates/mystify-audio/Cargo.toml` selects CPAL and Symphonia codecs. The root manifest patches the Vorbis codec.

Adopt a dedicated worker and explicit lifecycle. ONYX uses rodio rather than copying the DSP engine. No reference audio or code is bundled. No runtime profiling was performed.
