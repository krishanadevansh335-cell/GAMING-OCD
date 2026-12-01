# Bazzite Operating System Architecture

- **Source Evidence:** `Containerfile`, `build.py`, `Justfile`, `build_files/bazzite/`, `system_files/` (`b42cdec64f91b8218ff710724099cce6245805e0`)

## 1. Fedora Atomic / OCI Deployment Model
- **Base:** `ARG BASE_IMAGE_NAME="${BASE_IMAGE_NAME:-kinoite}"` (`Containerfile`).
- **Mechanism:** Root filesystem (`/usr`) is immutable and deployed atomically via `ostree`/`bootc` from signed OCI container images (`cosign.pub`, `secure_boot.der`).
- **Build Pipeline:** `build_files/bazzite/build.sh` orchestrates numbered scripts (`01-copy-brew-files.sh` through `12-finalize.sh`), installing akmod kernel modules (`03-install-kernel-akmods.sh`), Valve patches (`05-valve-patches.sh`), Steam/Lutris (`08-install-steam-lutris.sh`), and desktop configs (`10-configure-desktops.sh`).
- **Windows Equivalent:** Windows 11 uses a mutable NTFS OS volume (`Windows Update`, `DISM`/`SFC`, Volume Shadow Copy Restore Points) rather than atomic OCI images. `GAMING-OCD` is a desktop application, not an OS image — it provides **application-level** configuration snapshots (`%LOCALAPPDATA%\gaming-ocd\`) rather than OS-level image rollbacks.
