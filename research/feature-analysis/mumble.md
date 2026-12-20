# Repository Analysis: Mumble (`mumble-voip/mumble`)

- **Canonical URL:** `https://github.com/mumble-voip/mumble`
- **Default Branch / Inspected Commit SHA:** `master` @ `0d30a6da86c4b2ffd42db13bba62abbed0618ff6`
- **License:** `BSD-3-Clause` ([LICENSE](https://github.com/mumble-voip/mumble/blob/0d30a6da86c4b2ffd42db13bba62abbed0618ff6/LICENSE))
- **Classification:** `F. OPTIONAL_COMPANION` / `E. ARCHITECTURE_REFERENCE` (do not build a hosted voice service; integrate audio device management & optional Discord/Mumble companion control)

---

## 1. What the Project Does
Mumble is a low-latency, high-quality open-source VoIP client (`mumble`) and server (`murmur`) with positional audio, Opus encoding, noise suppression, and an in-game DirectX/OpenGL/Vulkan overlay.

## 2. Actual Architecture
C++17 / Qt / CMake monorepo (`CMakeLists.txt`):
- **`src/mumble/`**: Desktop VoIP client, audio input/output backends (WASAPI on Windows, PulseAudio/PipeWire/ALSA on Linux), Opus codec pipeline, RNNoise/SpeexDSP noise processing, Push-to-Talk (PTT), and voice-activation (VAD).
- **`src/murmur/`**: Dedicated VoIP server (`mumble-server`).
- **`overlay/`, `overlay_gl/`, `overlay_winx64/`**: Direct3D/OpenGL/Vulkan DLL hooks for in-game overlay rendering.
- **`plugins/`**: Positional audio game plugins (reading game memory for 3D audio).

## 3. How Main Features Work Internally
- **Low-Latency Audio Pipeline:** Captures PCM frames via WASAPI (Windows) or PipeWire/PulseAudio (Linux), runs preprocessor (AGC + noise suppression + VAD), encodes with **Opus**, and transmits over UDP (with TCP TLS control channel).
- **Push-to-Talk & Global Hotkeys:** Uses Windows raw input / low-level hooks for PTT without requiring game focus.
- **RPC / Control:** Supports Ice/gRPC (server) and `mumble://` URI / positional plugin ABI.

## 4. Important Source Directories & Files
- `CMakeLists.txt`, `dependencies.json` — Build & third-party dependency inventory.
- `src/mumble/` — Audio capture/playback, Opus, VAD/PTT, device selection.
- `src/murmur/` — Server daemon.
- `overlay_winx64/`, `plugins/` — In-game overlay & positional plugins.

## 5. Main Dependencies
- Qt, `libopus`, OpenSSL, Protobuf, SpeexDSP / RNNoise, ZeroC Ice (optional for Murmur).

## 6. Communication Mechanisms
- TLS over TCP (control) + OCB2-AES128 encrypted UDP (Opus voice packets); `mumble://` URI scheme.

## 7. Security & Permission Requirements
- Runs as normal user; note that `overlay_winx64` DLL injection is **incompatible** with strict kernel anti-cheats unless signed/allowlisted. GCC must **never** inject DLLs into games.

## 8. License Implications
- **BSD-3-Clause**: Permissive and compatible with MIT (requires retaining copyright notice and disclaimer if any code is reused, though GCC should not embed C++ VoIP engine code).

## 9. Useful GCC Features
- **Audio Device & Mic Selection Architecture:** Input/output device enumeration, PTT/VAD state concepts, and treating voice apps (Discord, Mumble, TeamSpeak) as protected `keep_running` companions rather than building a redundant VoIP server.

## 10. Recommended Integration Assessment (`F. OPTIONAL_COMPANION` + `E. ARCHITECTURE_REFERENCE`)
- **Benefit:** Confirms GCC should **not** build a standalone hosted voice service; instead provide Windows audio device switching (via WASAPI/CoreAudio) and protect Discord/Mumble in Game Mode.
- **Complexity:** Low.
- **Dependencies:** None added.
- **License / Security Implications:** BSD-3-Clause compatible; avoids DLL injection anti-cheat risks.
- **Maintenance Burden / Performance Overhead:** None.
- **Windows / Linux Compatibility:** Both Windows and Linux have native audio backends (WASAPI vs PipeWire).
- **Testing Requirements:** Audio device selection unit/integration tests when Audio page is implemented.

## 11. What Should Not Be Copied
- `murmur` server, `overlay_winx64` DLL injection hooks, `plugins/` game memory readers, or Qt UI.

## 12. Known Limitations
- Separate VoIP ecosystem; most target users use Discord as primary voice chat.

## 13. Evidence & Source References
- `https://github.com/mumble-voip/mumble` @ `0d30a6da86c4b2ffd42db13bba62abbed0618ff6` (`master`)
- Inspected files: `LICENSE`, `CMakeLists.txt`, `src/mumble/`, `src/murmur/`
