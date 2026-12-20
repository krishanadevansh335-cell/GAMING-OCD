# Mumble Windows Build & Runtime Dependencies

- **Source Evidence:** `CMakeLists.txt`, `dependencies.json`, `installer/`, `src/mumble/GlobalShortcut_win.cpp` (`0d30a6da86c4b2ffd42db13bba62abbed0618ff6`)

- **Build System:** CMake + MSVC (`vcpkg` / Mumble build env) targeting Windows 10/11 x64.
- **Core Dependencies:** Qt (GUI/network/core), `libopus`, `OpenSSL`, `Protobuf`, `SpeexDSP`, `RNNoise`, Windows SDK (`mmdeviceapi`, `audioclient`, `avrt`, `setupapi`).
- **Privileges:** Runs as a **standard unprivileged user**; installer (`installer/`) writes standard HKLM/HKCU registry entries and `mumble://` URI handler.
