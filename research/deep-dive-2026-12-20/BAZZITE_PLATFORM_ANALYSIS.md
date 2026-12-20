# Bazzite platform analysis

Bazzite is an immutable Fedora Atomic gaming desktop distribution. The GCC Linux adapter in the inspected workspace is a stub, and Windows-only modules do not imply Linux support.

| Capability | Evidence / state | GCC target |
|---|---|---|
| Steam library | Linux support is expected but not yet integrated | scan documented Steam library files and Steam URI |
| Heroic / Flatpak | scanner checks Heroic config paths; runtime launch needs Flatpak-aware URI/app checks | inspect user config read-only; use registered Heroic protocol or `flatpak run` with fixed app ID |
| Wine/Proton | no capability/runner selection engine | defer direct management; hand off to Steam/Heroic |
| Gamescope/Game Mode | not integrated | detect command/service support, report absent as Unsupported |
| Desktop | Bazzite variants differ in KDE/GNOME and session mode | use XDG/portal interfaces and runtime capability discovery |
| Audio/capture | no verified native parity | PipeWire/PulseAudio and portal capability adapters, tested separately |
| Boot switching | no safe implementation | remain unavailable; no bootloader writes in research |

A Bazzite feature matrix is a capability matrix, not a promise that every Bazzite installation has the same desktop, audio stack, Flatpak permissions, GPU or gaming session.
