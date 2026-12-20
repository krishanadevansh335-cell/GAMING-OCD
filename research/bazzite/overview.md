# Bazzite Overview (`ublue-os/bazzite`)

- **Repository URL:** `https://github.com/ublue-os/bazzite` (`main` @ `b42cdec64f91b8218ff710724099cce6245805e0`)
- **License:** `Apache-2.0` (`LICENSE`)
- **Role in GAMING-OCD:** Secondary Linux platform target & design reference for console-like gaming sessions (`RESEARCH_ONLY` on Windows; future `platform/linux` target).

Bazzite is an OCI-image-based Fedora Atomic distribution (Universal Blue) built around `kinoite` / `silverblue` base images (`Containerfile`), shipping pre-integrated Steam Gaming Mode (`gamescope-session-plus`), NVIDIA kernel modules (`bazzite-nvidia`), `gamemode`, `mangohud`, and atomic `rpm-ostree`/`bootc` rollbacks.

**Key Architectural Rule:** Do **not** port Fedora Atomic, `rpm-ostree`, `systemd`, or Linux kernel drivers into Windows 11. Instead, map what each Bazzite capability accomplishes to Windows 11-native APIs inside `platform/windows` while preserving `platform/linux` for future Bazzite integration.
