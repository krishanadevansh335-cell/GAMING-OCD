# Implementation status

Implemented in this change

- Lazy native local playback, pause/resume, seek, volume, output selection and cleanup
- Local tag extraction, incremental metadata reuse and bounded embedded artwork
- SQLite favorites, play counts and recent/most-played views
- Playlist playback and adding tracks, queue reordering and shuffle
- Local M3U text import/export using indexed file paths
- Opt-in game playlist and volume rules with previous playback restoration
- Last-session resume, media keys while the app receives keyboard input, and opt-in voice-call volume reduction
- Gaming performance setting disables music animations during tracked gameplay
- Expanded player with artwork-derived color and a fill-window layout
- Existing Navidrome playback retained
- Windows SMTC and Linux MPRIS adapters, external session controls and opt-in focused-window controller shortcuts

Verification is limited to automated tests and builds recorded in the final report. Audible playback, device disconnect recovery, Linux/Bazzite, voice coexistence and game impact require live testing.

Windows SMTC metadata, artwork and session discovery passed smoke tests. Linux was compile-checked in a portable harness and still needs live Bazzite testing. Physical media keys and controller shortcuts remain unverified. Full native streaming, lyrics, genre indexing, device hotplug recovery and controlled performance benchmarks remain incomplete. M3U import supports full paths to indexed files only. Export omits remote and missing tracks. The fill-window player stays inside the application window.
