# Security & Privilege Audit

## 1. Core Security Principles for GAMING-OCD
1. **Least Privilege by Default:** `GAMING-OCD` (`apps/desktop`) must run as a **standard unprivileged user**. Never set `requireAdministrator` in the main Tauri application manifest.
2. **Scoped Elevation:** Only specific operations that genuinely require admin rights (e.g., switching Windows Power Schemes if restricted, `PresentMon` ETW session if user isn't in *Performance Log Users*, or hardware Ring0 sensors) should either:
   - Run via a narrowly scoped, explicitly prompted elevated helper, OR
   - Gracefully degrade when running unprivileged (e.g., `NtSuspendProcess` works for same-user processes without Admin!).
3. **Never Touch Protected Processes:**
   - Core Windows (`csrss.exe`, `lsass.exe`, `dwm.exe`, `explorer.exe`, `svchost.exe`)
   - Audio (`audiodg.exe`) & GPU drivers (`nvcontainer.exe`, `nvdisplay.container.exe`)
   - Antivirus (`msmpeng.exe`)
   - Anti-Cheat (`easyanticheat.exe`, `battleye.exe`, `vgc.exe`, `eaanticheat.gameservice.exe`) — suspending or injecting into these risks account bans!
4. **No DLL Injection / Overlay Hooking:** Avoid `mumble/overlay_winx64`-style DirectX/Vulkan DLL injection; rely on Windows native APIs, PresentMon ETW, or external companion overlays.
5. **Command & Path Sanitization:** When launching `steam://`, `legendary`, `gogdl`, `obs-websocket`, or OpenRGB SDK, validate game IDs and executable paths to prevent argument injection.
6. **Crash Recovery Journal:** Every state mutation (process suspension, power plan switch, NVAPI profile) must persist its prior state to `%LOCALAPPDATA%\gaming-ocd\` so interrupted sessions recover cleanly on next launch.
