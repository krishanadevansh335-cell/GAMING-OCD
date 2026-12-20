# Mumble Source Architecture

- **Source Evidence:** `CMakeLists.txt`, `src/mumble/`, `src/murmur/`, `plugins/`, `overlay_winx64/` (`0d30a6da86c4b2ffd42db13bba62abbed0618ff6`)

## Key Modules
1. **Client (`src/mumble/`):** Qt desktop application handling audio capture/playback (`AudioInput`, `AudioOutput`, `WASAPI`, `PulseAudio`, `CoreAudio`), DSP (`AudioPreprocessor`), global hotkeys (`GlobalShortcut_win.cpp`), and server connection (`ServerHandler`).
2. **Server (`src/murmur/`):** Dedicated `mumble-server` daemon managing rooms, ACLs, and UDP/TLS packet routing.
3. **Positional Audio & Overlay (`plugins/`, `overlay_winx64/`):** Optional in-game DirectX/OpenGL/Vulkan hooks (`overlay_winx64`) and memory-reading plugins. **GAMING-OCD must not copy `overlay_winx64` or memory plugins** due to anti-cheat interference risks.
