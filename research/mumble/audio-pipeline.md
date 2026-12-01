# Mumble Windows Audio Pipeline

- **Source Evidence:** `src/mumble/WASAPI.h`, `src/mumble/WASAPI.cpp`, `src/mumble/WASAPINotificationClient.h`, `src/mumble/AudioInput.cpp`, `src/mumble/AudioOutput.cpp` (`0d30a6da86c4b2ffd42db13bba62abbed0618ff6`)

## 1. Windows Device Enumeration & Hot-Plug
- `WASAPISystem::getDevices(EDataFlow)`, `getInputDevices()`, and `getOutputDevices()` use Microsoft Core Audio (`IMMDeviceEnumerator`, `IMMDeviceCollection`, `PKEY_Device_FriendlyName`) to enumerate capture (`eCapture`) and render (`eRender`) endpoints.
- `WASAPINotificationClient` implements `IMMNotificationClient` to detect USB/Bluetooth headset plug/unplug events dynamically.

## 2. Capture → Playback Flow
1. `WASAPIInput` opens `IAudioClient` + `IAudioCaptureClient` (using `AvSetMmThreadCharacteristicsW` via `avrt.h` for low-latency MMCSS audio priority).
2. Captured PCM frames pass through `AudioPreprocessor` (AEC, noise suppression, AGC, VAD/PTT gate).
3. Frames are encoded with `libopus` (`AudioInput.cpp`) and sent over encrypted UDP.
4. Received Opus packets are decoded (`AudioOutputSpeech.cpp`), buffered (`AudioOutputBuffer.cpp`), mixed, and written to `IAudioRenderClient` (`WASAPIOutput`).
