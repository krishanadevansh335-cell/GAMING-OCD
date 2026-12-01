# Bazzite Gaming Session & Console Experience

- **Source Evidence:** `build_files/bazzite-deck/03-install-gamescope-session.sh`, `system_files/deck/`, `system_files/desktop/` (`b42cdec64f91b8218ff710724099cce6245805e0`)

## 1. How Bazzite Delivers a Console Session
- **`gamescope-session-plus`:** `03-install-gamescope-session.sh` installs `/usr/share/gamescope-session-plus/bootstrap_steam.tar.zst` so handheld/HTPC variants (`bazzite-deck`) boot directly into a Steam Big Picture / Gamescope Wayland micro-compositor instead of a full KDE Plasma desktop, with session switching back to Desktop mode.
- **Controller & Display:** Gamescope handles resolution scaling, FSR/NIS, frame-rate limiting, HDR, and VRR at the compositor level.

## 2. Reproducing Console UX on Windows 11 (Without Replacing Explorer)
- **Full-Screen Shell:** `apps/desktop` (Tauri 2) provides a borderless/fullscreen 10-foot React UI with gamepad navigation (`XInput`/`GameInput` in later milestones).
- **Explorer Safety:** Do **not** replace `explorer.exe` in Windows; instead, suspend non-essential background user processes via `NtSuspendProcess` (`platform/windows/src/process_freezer.rs`) while keeping `explorer.exe` and `dwm.exe` protected in `ProcessWhitelist`.
- **Startup & Recovery:** Register optional login startup via Windows Task Scheduler / `Startup` without requiring Admin; `WaitForSingleObject` automatically restores desktop state when the game exits.
