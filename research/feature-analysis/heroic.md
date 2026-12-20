# Repository Analysis: Heroic Games Launcher (`Heroic-Games-Launcher/HeroicGamesLauncher`)

- **Canonical URL:** `https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher`
- **Default Branch / Inspected Commit SHA:** `main` @ `f263b469a1200c4bee1401d0a8826f9736a806cc`
- **License:** `GPL-3.0-only` ([COPYING](https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/blob/f263b469a1200c4bee1401d0a8826f9736a806cc/COPYING), `package.json`)
- **Classification:** `C. ADAPTER_IMPLEMENTATION` / `F. OPTIONAL_COMPANION` (invoke installed Heroic / Legendary / gogdl / Nile CLIs as external subprocesses rather than copying GPL-3.0 Electron code)

---

## 1. What the Project Does
Heroic Games Launcher (v3.0.0-beta.1) is a cross-platform (Windows, Linux, macOS) Electron + React launcher for Epic Games (`legendary`), GOG (`gogdl`), Amazon Games (`nile`), sideloaded apps, and Zoom Platform.

## 2. Actual Architecture
Electron + TypeScript + React monorepo (`electron-vite`):
- **`src/backend/`**: Node/Electron main process with modular `storeManagers/` (`legendary/`, `gog/`, `nile/`, `sideload/`, `steam/`, `zoom/`, `storeManagerCommon/`), `downloadmanager/`, `cloud_saves/`, `wine/`, `anticheat/`, `known_fixes/`.
- **`src/frontend/`**: React UI communicating over Electron IPC.
- **`src/preload/`**: Typed IPC bridge exposing backend handlers to renderer.
- **`src/common/`**: Shared TypeScript types.

## 3. How Main Features Work Internally
- **CLI Runner Abstraction (`src/backend/storeManagers/`):** Heroic does **not** reimplement Epic/GOG/Amazon proprietary APIs inside Electron; instead, it bundles/invokes external CLI runners:
  - **Legendary** (`legendary` CLI) for Epic Games auth, library sync, download, and launch.
  - **gogdl** (`gogdl` CLI) for GOG Galaxy APIs, cloud saves, and installation.
  - **Nile** (`nile` CLI) for Amazon Games.
- **Launch Arguments & Env Vars:** `storeManagerCommon` merges global settings, per-game `game_overrides`, `known_fixes`, and Wine/Proton environment variables before spawning the runner CLI.
- **Anticheat & Compatibility:** `src/backend/anticheat/` and `wiki_game_info/` fetch compatibility/anti-cheat status for titles.

## 4. Important Source Directories & Files
- `package.json` — Electron + Vite + Vitest + Playwright + Jest scripts and dependencies.
- `src/backend/storeManagers/legendary/`, `gog/`, `nile/` — Storefront CLI adapters.
- `src/backend/storeManagers/storeManagerCommon/` — Shared runner contract.
- `src/backend/anticheat/` & `src/backend/known_fixes/` — Compatibility metadata.
- `e2e/` — Playwright end-to-end tests.

## 5. Main Dependencies
- Electron, React, TypeScript, `electron-store`, `adm-zip`, `easydl`, `fuse.js`, `i18next`, `semver`, `shlex`. External CLI binaries: `legendary`, `gogdl`, `nile`.

## 6. Communication Mechanisms
- Electron `ipcMain` / `ipcRenderer` via `src/preload/`; child process `spawn` with stdout/stderr streaming to parse CLI JSON/progress from `legendary`/`gogdl`/`nile`.

## 7. Security & Permission Requirements
- Runs unprivileged as normal desktop user; relies on each CLI runner's OAuth token storage.

## 8. License Implications
- **GPL-3.0-only**: Copyleft. **Do not copy TypeScript/React code from Heroic into `GAMING-OCD`**. Instead, GCC can either:
  1. Scan Heroic's local installed-games JSON/config files (`installed.json`, `library.json`) as a read-only data adapter, OR
  2. Invoke `legendary` / `gogdl` / `nile` (or Heroic's own CLI/URI) as external subprocesses (`ADAPTER_IMPLEMENTATION` / `OPTIONAL_COMPANION`), keeping a clean process boundary.

## 9. Useful GCC Features
- **Subprocess CLI Adapter Pattern:** Delegating Epic/GOG/Amazon storefront auth & downloads to `legendary`/`gogdl`/`nile` instead of maintaining fragile reverse-engineered HTTP clients in Rust.
- **Per-game overrides & known-fixes catalog** structure.

## 10. Recommended Integration Assessment (`C. ADAPTER_IMPLEMENTATION` + `F. OPTIONAL_COMPANION`)
- **Benefit:** High — unlocks Epic, GOG, and Amazon libraries without duplicating storefront auth/CDN logic.
- **Complexity:** Medium (subprocess JSON/stdout adapter in `gcc-library` / `gcc-launcher`).
- **Dependencies:** External optional CLI tools (`legendary`, `gogdl`, `nile`) or user-installed Heroic.
- **License Implications:** Clean process boundary avoids GPL-3.0 linking/copying taint in GCC's MIT codebase.
- **Security Implications:** Must sanitize game IDs/args passed to CLI subprocesses; never log OAuth tokens.
- **Maintenance Burden:** Low — upstream CLI tools handle storefront protocol changes.
- **Performance Overhead:** Minimal (invoked only on scan/launch).
- **Windows / Linux Compatibility:** Works on both Windows 11 and Bazzite Linux.
- **Testing Requirements:** Mock CLI JSON outputs in `gcc-library` unit tests.

## 11. What Should Not Be Copied
- Heroic's Electron shell, GPL-3.0 TypeScript source files, or branding/icons.

## 12. Known Limitations
- Requires external CLI binaries (`legendary`, `gogdl`, `nile`) or Heroic to be installed if user wants Epic/GOG/Amazon support without official launchers.

## 13. Evidence & Source References
- `https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher` @ `f263b469a1200c4bee1401d0a8826f9736a806cc` (`main`)
- Inspected files: `COPYING`, `package.json`, `src/backend/storeManagers/`
