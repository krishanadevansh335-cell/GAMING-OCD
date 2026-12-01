# Linux Implementation Plan (Secondary Platform: Bazzite / SteamOS-like)

**Status:** Deferred until Windows 11 Milestones 1–4 and BitLocker/UEFI/Secure Boot pre-checks are complete.

## Target `platform/linux` Adapter Design
Informed by `ublue-os/bazzite` (`Apache-2.0`), `FeralInteractive/gamemode` (`BSD-3-Clause`), `flightlessmango/MangoHud` (`MIT`), and `ValveSoftware/Proton`:

1. **Game Discovery (`gcc-library`):** Already supports `~/.local/share/Steam`, `~/.steam/steam`, and Flatpak Steam paths; extend with Heroic/Lutris/Bottles JSON manifest readers.
2. **Game Mode (`platform/linux`):** Do **not** port `NtSuspendProcess` or Windows power plans. Instead, request `com.feralinteractive.GameMode` over D-Bus (`gamemoded`) and optionally wrap launches with `gamescope` + `mangohud`.
3. **Compatibility (`gcc-compatibility`):** Integrate ProtonDB tier records and EAC/BattlEye Linux runtime status (`Heroic/src/backend/anticheat` pattern) with explicit confidence/expiration timestamps.
4. **Controlled OS Switching (`gcc-routing`):** Implement `BootRouter` for Windows (`bcdedit` / UEFI `BootNext`) and Linux (`grub2-reboot` / `systemd-boot`) **only** after verifying BitLocker recovery key status and Secure Boot MOK compatibility.
