# Repository Analysis: Bottles (`bottlesdevs/Bottles`)

- **Canonical URL:** `https://github.com/bottlesdevs/Bottles`
- **Default Branch / Inspected Commit SHA:** `main` @ `f373047004561a5609e083a6f884fde8391d4cf6`
- **License:** `GPL-3.0-only` ([COPYING.md](https://github.com/bottlesdevs/Bottles/blob/f373047004561a5609e083a6f884fde8391d4cf6/COPYING.md))
- **Classification:** `E. ARCHITECTURE_REFERENCE` (Linux-only Wine prefix & environment reference; not a Windows dependency)

---

## 1. What the Project Does
Bottles is a Linux GTK4/Libadwaita desktop application for managing isolated Wine/Proton prefixes ("bottles"), installing Windows dependencies (`dxvk`, `vkd3d`, fonts), and running Windows software/games on Linux.

## 2. Actual Architecture
Python + Meson + GTK4 application (`bottles/`):
- **`bottles/backend/`**: Wine/Proton runner orchestration, component managers, `winebridge`, `vdf.py`, `nvidia.py`, dependency installers, and environment builders.
- **`bottles/frontend/`**: GTK4/Adwaita UI (`meson.build`).
- **`bottles/fvs/`**: File Versioning System (FVS) for snapshotting and rolling back prefix states.

## 3. How Main Features Work Internally
- **Isolated Environments (Bottles):** Each app/game gets an isolated `WINEPREFIX`, runner version, DLL overrides, and environment variables (`DXVK`, `VKD3D`, `FSR`, `GameMode`, `MangoHud`).
- **State Snapshots (`bottles/fvs/`):** Uses file-level versioning to snapshot a Wine prefix before risky dependency installs and revert cleanly.
- **Flatpak Sandboxing:** Distributed primarily as a Flatpak, using `xdg-desktop-portal` and `flatpak-spawn` for host boundary management.

## 4. Important Source Directories & Files
- `bottles/backend/` — Wine runner, dependency manager, `utils/nvidia.py`, `utils/vdf.py`.
- `bottles/fvs/` — Prefix versioning & rollback.
- `bottles/frontend/` — GTK4 UI.
- `meson.build`, `requirements.txt`, `COPYING.md`.

## 5. Main Dependencies
- Python 3, PyGObject (GTK4 / Libadwaita), `pyyaml`, `requests`, `icoextract`, `patool`, `orjson`, Wine/Proton/DXVK/VKD3D binaries.

## 6. Communication Mechanisms
- Direct Python backend calls from GTK4 UI; subprocess execution of `wine`, `wineserver`, `mangohud`, `gamemoderun`.

## 7. Security & Permission Requirements
- Runs unprivileged inside Flatpak or user session; Flatpak sandbox restricts filesystem visibility unless explicitly granted.

## 8. License Implications
- **GPL-3.0-only**: Copyleft. Do not copy Python code or FVS code into `GAMING-OCD`.

## 9. Useful GCC Features
- **Per-Game Environment Profile Model:** Environment variable overrides, DLL/runtime toggles, and snapshot/rollback concepts for `platform/linux` and `gcc-compatibility`.

## 10. Recommended Integration Assessment (`E. ARCHITECTURE_REFERENCE`)
- **Benefit:** Useful design reference for future `platform/linux` prefix/environment management.
- **Complexity:** Low (reference only).
- **Dependencies:** None on Windows (Linux-only).
- **License / Security Implications:** Safe as reference; zero GPL taint.
- **Maintenance Burden / Performance Overhead:** None.
- **Windows / Linux Compatibility:** Linux-only. Do not treat Wine prefix management as a Windows requirement.
- **Testing Requirements:** Deferred to Linux phase.

## 11. What Should Not Be Copied
- Python/GTK4 stack, Wine prefix machinery on Windows, or GPL-3.0 source code.

## 12. Known Limitations
- Linux-specific; irrelevant to Windows 11 Milestone 1–4 execution.

## 13. Evidence & Source References
- `https://github.com/bottlesdevs/Bottles` @ `f373047004561a5609e083a6f884fde8391d4cf6` (`main`)
- Inspected files: `COPYING.md`, `pyproject.toml`, `bottles/backend/`, `bottles/fvs/`
