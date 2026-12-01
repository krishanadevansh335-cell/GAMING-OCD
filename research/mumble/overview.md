# Mumble Overview (`mumble-voip/mumble`)

- **Repository URL:** `https://github.com/mumble-voip/mumble` (`master` @ `0d30a6da86c4b2ffd42db13bba62abbed0618ff6`)
- **License:** `BSD-3-Clause` (`LICENSE`)
- **Windows Support:** First-class native Windows client (`WASAPI.cpp`, `GlobalShortcut_win.cpp`, `installer/`) and server (`murmur`).

**Key Finding:** Mumble is **already** cross-platform with native Windows 11 WASAPI audio, Opus encoding, SpeexDSP/RNNoise noise suppression, and Windows Push-to-Talk. `GAMING-OCD` should integrate Mumble as an **external companion** (`WINDOWS_EXISTING_PROJECT`) and protect `mumble.exe` in `keep_running` rather than rebuilding a VoIP client/server.
