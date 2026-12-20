# Bazzite → Windows 11 Feature Equivalents Summary

| Bazzite Subsystem | Bazzite Implementation | Windows 11 Equivalent | GAMING-OCD Status |
| :--- | :--- | :--- | :--- |
| **OS Base & Rollback** | Fedora Atomic / `rpm-ostree` | Windows Update / Restore Points (OS) + GCC Lockfile (App) | App lockfile **implemented** |
| **Console Shell** | `gamescope-session-plus` | Tauri 2 Fullscreen React UI + `explorer.exe` preserved | Shell **implemented** |
| **GameMode** | Feral `gamemoded` (D-Bus) | `NtSuspendProcess` + `PowerSetActiveScheme` + `SetPriorityClass` | Freezer **implemented**; Power M2 |
| **Performance Overlay** | MangoHud (Vulkan/GL layer) | Intel **PresentMon** (ETW) + NVAPI + PDH | Planned M3 (`gcc-telemetry`) |
| **Compatibility** | Proton / DXVK / VKD3D | Native Windows Direct3D / Vulkan | Native on Windows |
| **Audio Routing** | PipeWire + WirePlumber | WASAPI / Core Audio (`IMMDeviceEnumerator`) | Implementing in Phase 7 |
| **Controllers** | `evdev` / Steam Input | XInput / Windows GameInput | Planned M4 |
