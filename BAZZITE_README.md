# Bazzite Architecture & Backend Guide

> Reference documentation generated from inspecting the `ublue-os/bazzite` repository.

## 1. Overview
**Bazzite** is a custom **Fedora Atomic** operating system image built on **Universal Blue (`ublue-os`)** cloud-native OCI container technology. It brings an out-of-the-box Linux gaming experience to desktops, HTPCs, and handhelds (including Steam Deck and alternative handhelds).

### Core Upstream Foundations
- **Fedora Atomic:** Kinoite (KDE) and Silverblue (GNOME) base images.
- **Universal Blue:** `ghcr.io/ublue-os/kinoite-main`, `ghcr.io/ublue-os/silverblue-main`, `akmods`, `akmods-extra`, `akmods-nvidia`, `brew`, `uupd`, and `yafti-gtk` (Bazzite Portal).

---

## 2. What "Backend" Means in Bazzite
Bazzite has **no conventional web-application backend or API server**. Its backend consists of:

1. **CI/CD Build & Distribution Infrastructure:**
   - `build.py`: Single source of truth for the `IMAGES` matrix (`bazzite`, `bazzite-gnome`, `bazzite-deck`, `bazzite-nvidia`, `bazzite-dx`, etc.), version tagging, and CI subcommands (`matrix`, `version`, `resolve`, `build`, `rechunk`, `sbom`, `test`, `push`, `sign`).
   - `Containerfile`: Multi-stage OCI build combining the base image, `akmods` kernel/driver RPMs, `brew`, `system_files/`, `firmware/`, and `steam_bootstrap/`.
   - `.github/workflows/build.yml` & `build_iso.yml`: Automated builds, `bootc container lint`, `cosign` signing (`cosign.pub`), and publishing to `ghcr.io/ublue-os/*` and live ISOs (`installer/iso.yaml`).

2. **On-Device System Infrastructure:**
   - **Atomic Deployment & Updates:** `rpm-ostree` / `bootc` + `uupd` (automated background updates for OS images, Flatpaks, and Brew).
   - **Systemd Services (`system_files/`):** `bees` (Wine/Proton prefix deduplication), `sched-ext` (`scx`) CPU schedulers, Kyber I/O scheduler, `SDGyroDSU`, and hardware/input rules (`xone`, OpenRazer, OpenTabletDriver, Input Remapper).
   - **Task Runner (`Justfile` / `just_scripts/`):** `ujust` recipes for user-facing system tweaks and driver installs.
   - **User-Space App Layer:** Flatpak (managed via Flatseal, Warehouse, Gear Lever), Distrobox (containers), Homebrew (`brew`), and Waydroid (Android apps).

---

## 3. End-to-End Flows
- **Build & Publish:** GitHub Actions (`build.yml`) → `build.py matrix` → `Containerfile` + `build_files/build.sh` → `build-initramfs.sh` (`dracut --no-hostonly --reproducible --add fido2`) → `bootc container lint` → rechunk + SBOM → `cosign` sign → push to `ghcr.io/ublue-os/*`.
- **Install:** Fresh install via live ISO (`download.bazzite.gg` / `installer/iso.yaml`) or `rpm-ostree rebase` from Fedora Atomic.
- **Boot:** GRUB2 (with previous deployments & Windows dual-boot preserved) → OGC kernel + `dracut` initramfs → KDE/GNOME (Desktop) or `gamescope` Steam Game Mode (`bazzite-deck`).
- **Update & Rollback:** `uupd` stages new OCI image via `rpm-ostree`/`bootc`; reboot activates it. If issues occur, select the previous deployment in GRUB or run `rpm-ostree rollback`.
