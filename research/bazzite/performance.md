# Bazzite Performance & Gaming Optimization

- **Source Evidence:** `build_files/bazzite/07-install-packages.sh`, `system_files/deck/`, `system_files/desktop/` (`b42cdec64f91b8218ff710724099cce6245805e0`)

## 1. Linux Performance Stack in Bazzite
- **Feral GameMode (`gamemoded`):** D-Bus service adjusting Linux CPU governor (`performance`), I/O priority, process niceness, and GPU power states per game session.
- **MangoHud:** Vulkan/OpenGL layer rendering FPS, frame times, CPU/GPU temps, and power draw.
- **Gamescope:** Micro-compositor isolating game rendering and frame pacing.

## 2. Windows 11 Equivalents (Verified Mechanisms)
| Bazzite Mechanism | Windows 11 Equivalent | GAMING-OCD Implementation |
| :--- | :--- | :--- |
| `gamemoded` CPU governor | `PowerSetActiveScheme` (High/Ultimate Performance) | `platform/windows` (Milestone 2A) |
| `gamemoded` process niceness | `SetPriorityClass(HIGH_PRIORITY_CLASS)` | `platform/windows` (Milestone 2A; never `REALTIME`) |
| `systemd`/desktop isolation | `NtSuspendProcess` / `NtResumeProcess` with `keep_running` | **Implemented** (`process_freezer.rs`) |
| `MangoHud` telemetry | **Intel PresentMon** (ETW) + **NVAPI** + Windows PDH | `gcc-telemetry` (Milestone 3) |
| `P-core / E-core` pinning | Windows 11 Intel Thread Director | Deferred unless M3 PresentMon proves a need |
