# Linux / Bazzite Feature-Equivalence Matrix (Future Secondary Platform)

| Capability | Classification | Bazzite / Linux Implementation | Status |
| :--- | :--- | :--- | :--- |
| Gaming Session | `LINUX_ONLY` | `gamescope-session-plus` / Steam Big Picture | Deferred (`platform/linux`) |
| GameMode | `LINUX_ONLY` | `FeralInteractive/gamemode` via D-Bus (`com.feralinteractive.GameMode`) | Deferred |
| Telemetry Overlay | `LINUX_ONLY` | `flightlessmango/MangoHud` | Deferred |
| Audio | `LINUX_ONLY` | PipeWire + WirePlumber | Deferred |
| Compatibility | `LINUX_ONLY` | `ValveSoftware/Proton` + DXVK + VKD3D-Proton | Deferred |
| VoIP Companion | `CROSS_PLATFORM` | Official Mumble Linux client (`PulseAudio.cpp` / PipeWire) | Deferred |
| OS Rollback | `LINUX_ONLY` | `rpm-ostree` / `bootc` atomic deployments | OS-level (Bazzite) |
