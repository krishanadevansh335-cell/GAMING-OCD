# Repository Analysis: Bazzite (`ublue-os/bazzite`)

- **Canonical URL:** `https://github.com/ublue-os/bazzite`
- **Default Branch / Inspected Commit SHA:** `main` @ `b42cdec64f91b8218ff710724099cce6245805e0`
- **License:** `Apache-2.0` ([LICENSE](https://github.com/ublue-os/bazzite/blob/b42cdec64f91b8218ff710724099cce6245805e0/LICENSE))
- **Classification:** `E. ARCHITECTURE_REFERENCE` (future `platform/linux` secondary platform target)

---

## 1. What the Project Does
Bazzite is an OCI-image-based, atomic Fedora Linux distribution (Universal Blue) tailored for desktop and handheld PC gaming, delivering SteamOS-like GameScope sessions, pre-configured NVIDIA/AMD drivers, and atomic `bootc`/`rpm-ostree` rollbacks.

## 2. Actual Architecture
Declarative container/OCI image build system (`Containerfile`, `build.py`, `Justfile`):
- **`build_files/`**: Image-variant build scripts (`bazzite/`, `bazzite-deck/`, `bazzite-dx/`, `bazzite-nvidia/`).
- **`system_files/`**: Pre-packaged systemd units, udev rules, sysctl/modprobe configs, and `gamescope-session` integrations.
- **`steam_bootstrap/`** & **`just_scripts/`**: First-boot Steam setup and `ujust` user maintenance recipes.
- **`installer/`** & **`firmware/`**: ISO/installer configs and handheld hardware quirks.

## 3. How Main Features Work Internally
- **Atomic Updates & Rollback:** Built as signed OCI container images (`cosign.pub`, `secure_boot.der`); OS updates stage a new deployment tree and allow instant GRUB/BLS rollback if an update breaks drivers.
- **NVIDIA Support (`bazzite-nvidia`):** Separate image variant bundling signed NVIDIA kernel modules and Wayland/Gamescope fixes.
- **Gaming Session Isolation:** Uses `gamescope` + `systemd` user units + `mangohud` + `gamemode` to isolate the gaming compositor from background desktop bloat.

## 4. Important Source Directories & Files
- `Containerfile`, `build.py`, `Justfile` — Image assembly and variant orchestration.
- `build_files/bazzite-nvidia/` — NVIDIA driver integration layer.
- `system_files/` — Systemd units, sysctl tuning, and Gamescope session scripts.
- `just_scripts/` — Curated `ujust` system tasks.

## 5. Main Dependencies
- Fedora Atomic (`ostree` / `bootc`), `gamescope`, `steam`, `mangohud`, `gamemode`, NVIDIA open/proprietary drivers, `podman`/Buildah.

## 6. Communication Mechanisms
- Standard Linux interfaces: `systemd` D-Bus units, `bootc`/`rpm-ostree` CLI, `ujust` recipes, GRUB/BLS boot entries.

## 7. Security & Permission Requirements
- Signed OCI images (`cosign`) and Secure Boot MOK enrollment (`secure_boot.der`). System-level changes require `polkit`/`sudo` or `rpm-ostree` elevation.

## 8. License Implications
- **Apache-2.0**: Permissive and compatible with MIT. GCC does not bundle Bazzite, so license impact is minimal; any future `platform/linux` systemd/boot scripts adapted from Bazzite must preserve Apache-2.0 notices if copied verbatim.

## 9. Useful GCC Features
- **Secondary Platform Target:** Guides how `platform/linux` should detect Bazzite (`os-release`), switch power profiles, and invoke `gamescope` or `bootc`/`grub2-reboot` for dual-boot handoff.
- **Architectural Lesson:** Keep `platform/windows` and `platform/linux` strictly separated — Linux's `systemd`/`cgroups`/`gamescope` mechanisms do not map 1:1 to Windows.

## 10. Recommended Integration Assessment (`E. ARCHITECTURE_REFERENCE`)
- **Benefit:** Essential reference for future Phase 2/Linux support and dual-boot OS handoff (`gcc-routing`).
- **Complexity:** Low now (deferred until Windows-first GCC is stable).
- **Dependencies:** None on Windows 11.
- **License / Security Implications:** Apache-2.0 compatible; dual-boot handoff requires explicit user confirmation + BitLocker/Secure Boot pre-checks.
- **Maintenance Burden / Performance Overhead:** None on Windows.
- **Windows / Linux Compatibility:** Linux-only target.
- **Testing Requirements:** Validate in a Bazzite VM / dual-boot partition when Linux phase begins.

## 11. What Should Not Be Copied
- Fedora/ostree image build pipelines (`Containerfile`, `build.py`) or Linux-only `systemd` units into Windows code paths.

## 12. Known Limitations
- Not applicable to Windows 11 primary release; anti-cheat games (e.g. kernel-level Windows AC) still require Windows.

## 13. Evidence & Source References
- `https://github.com/ublue-os/bazzite` @ `b42cdec64f91b8218ff710724099cce6245805e0` (`main`)
- Inspected files: `LICENSE`, `Containerfile`, `build_files/`
