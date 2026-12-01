# Mumble Voice Processing & External DSP

- **Source Evidence:** `src/mumble/AudioPreprocessor.h`, `src/mumble/AudioPreprocessor.cpp`, `dependencies.json` (`0d30a6da86c4b2ffd42db13bba62abbed0618ff6`)

## Implemented vs External Libraries
- **Codec:** **Opus** (`libopus`) — low-latency speech encoding (external library).
- **Echo Cancellation (AEC) & AGC:** **SpeexDSP** (`SpeexEchoState_`, `SpeexPreprocessState_` in `AudioPreprocessor.h`) — external library.
- **Noise Suppression:** SpeexDSP + **RNNoise** (recurrent neural network denoiser, build/option dependent).
- **Voice Activity Detection (VAD) & Push-to-Talk (PTT):** Mumble-native gating in `AudioInput.cpp` + OS hotkey hooks in `GlobalShortcut_win.cpp` (Windows raw/hook input).

**Takeaway for GAMING-OCD:** Do not reimplement Opus/SpeexDSP/RNNoise in `GAMING-OCD`; let Mumble/Discord handle VoIP DSP while `GAMING-OCD` manages Windows audio devices and protects `mumble.exe`/`discord.exe` from suspension.
