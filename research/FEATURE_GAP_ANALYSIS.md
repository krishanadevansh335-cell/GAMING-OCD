# Feature Gap Analysis & Release Triage

| Category | Capability | Target Phase | Rationale |
| :--- | :--- | :--- | :--- |
| **Library** | Steam VDF/ACF auto-discovery | **Initial Release (Done)** | Core Windows launcher foundation. |
| **Library** | Broken-install & duplicate detection | **Initial Release** | Prevents dead tiles when games are uninstalled outside GCC. |
| **Library** | Per-game launch args, env vars, playtime | **Initial Release** | Essential Playnite-inspired launcher baseline (`gcc-database`). |
| **Library** | Epic / GOG / Heroic CLI adapter | **Later Release (Post-M4)** | Add after Steam + Game Mode + PresentMon are rock-solid. |
| **Game Mode** | `keep_running` whitelist + auto-resume | **Initial Release (Done)** | Protects Discord/Steam; zero manual resume. |
| **Game Mode** | Power plan + `SetPriorityClass` + NVAPI | **Initial Release (M2)** | Reversible Windows/GPU performance levers. |
| **Game Mode** | Crash recovery for power/NVAPI state | **Initial Release (M2)** | Extends existing `suspended_session.lock` pattern. |
| **Game Mode** | Manual P-core/E-core CPU affinity pinning | **Deferred / Conditional** | Only implement if M3 PresentMon proves Windows 11 Thread Director leaves fps on the table. |
| **Performance** | PresentMon FPS, 1% low & before/after delta | **Initial Release (M3)** | Required to prove honest fps gains instead of guessing. |
| **Performance** | GPU temps/clocks (NVAPI) + CPU/RAM (PDH) | **Initial Release (M3)** | Low-overhead, unprivileged Windows telemetry. |
| **Performance** | Ring0 fan/voltage sensors | **Later Release** | Requires admin/driver (`LibreHardwareMonitor` sidecar); keep optional. |
| **Audio / Stream** | OBS WebSocket control & per-app audio | **Later Release** | Nice-to-have integrations after core launcher + telemetry ship. |
| **Hardware** | OpenRGB SDK integration | **Later Release (Optional)** | Purely cosmetic; keep optional over TCP `127.0.0.1:6742`. |
| **Linux / Routing** | Bazzite dual-boot handoff & `platform/linux` | **Later Release** | Requires BitLocker/UEFI/Secure Boot audit first; never block Windows v1. |
| **Rejected** | Hosted Mumble VoIP server (`murmur`) | **Rejected** | Users already use Discord/Mumble; no justification to host voice. |
| **Rejected** | In-game DirectX/Vulkan DLL overlay | **Rejected** | High anti-cheat ban risk; use PresentMon/MangoHud/external overlays. |
| **Rejected** | Wholesale OS debloating / Defender disable | **Rejected** | Violates safety & least-privilege rules. |
