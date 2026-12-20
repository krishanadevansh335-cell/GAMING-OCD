# Implementation Decisions (Bazzite & Mumble)

1. **Windows 11 First:** All active Phase 7 implementation targets `platform/windows` and `apps/desktop`. `platform/linux` stays strictly isolated.
2. **Mumble as External Companion (`WINDOWS_EXISTING_PROJECT`):** Detect installed/running `mumble.exe`, protect it in `keep_running`, and launch it from `GAMING-OCD`. Do not rebuild Opus/SpeexDSP/TLS/UDP VoIP.
3. **Native Windows Audio Enumeration (`WINDOWS_NATIVE`):** Enumerate capture/playback devices using Windows Core Audio / WASAPI (`IMMDeviceEnumerator` or PowerShell/Win32 fallback) in `platform/windows/src/audio.rs` without requiring Admin.
4. **No Explorer Replacement / No Kernel Drivers:** Preserve `explorer.exe` and avoid `overlay_winx64`-style DLL injection.
