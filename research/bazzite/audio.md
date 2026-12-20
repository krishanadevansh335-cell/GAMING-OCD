# Bazzite Audio & Peripherals vs Windows 11

- **Source Evidence:** `build_files/bazzite/07-install-packages.sh`, `system_files/desktop/`, `system_files/deck/` (`b42cdec64f91b8218ff710724099cce6245805e0`)

## 1. Linux Audio & Input Architecture
- **Audio:** **PipeWire** + **WirePlumber** session manager, exposing PulseAudio/ALSA compatibility sockets for games, voice apps (Mumble/Discord), and Bluetooth headsets.
- **Input:** `evdev` / `hidraw` / Steam Input (`udev` rules).

## 2. Windows 11 Equivalents
- **Audio:** **WASAPI** (Windows Audio Session API) and Core Audio (`IMMDeviceEnumerator`, `IAudioSessionManager2`) handle low-latency capture/playback, per-app volume, and Bluetooth/USB endpoint switching natively.
- **Input:** **XInput** (Xbox/standard controllers) and Microsoft **GameInput** API.
- **Architecture Rule:** Keep `platform/windows/src/audio.rs` (Core Audio/WASAPI) strictly separate from any future `platform/linux` PipeWire/WirePlumber adapter.
