# License & Legal Audit

- **GAMING-OCD Target License:** `MIT` (as declared in root `Cargo.toml`)
- **Audit Scope:** All 20 investigated external repositories + current `GAMING-OCD` workspace dependencies.

---

## 1. External Repository License Matrix

| Repository | Inspected License | Compatibility with MIT Core | Allowed Integration Path | Legal Obligations / Risks |
| :--- | :--- | :--- | :--- | :--- |
| **PresentMon** | `MIT` | **Compatible** | `DIRECT_INTEGRATION` / `ADAPTER_IMPLEMENTATION` | Retain Intel copyright notice if bundling binary/API headers. |
| **Playnite** | `MIT` | **Compatible** | `ARCHITECTURE_REFERENCE` | Retain MIT notice if any schema/code is adapted. |
| **CapFrameX** | `MIT` | **Compatible** | `ARCHITECTURE_REFERENCE` | Reference only (C#/.NET). |
| **winutil** | `MIT` | **Compatible** | `ARCHITECTURE_REFERENCE` | Audit individual PowerShell tweaks; do not bundle wholesale. |
| **rea** | `MIT` | **Compatible** | `OPTIONAL_COMPANION` (dev tool) | Contains `THIRD_PARTY_NOTICES.md` for bridges. |
| **Awesome-REA** | `MIT` | **Compatible** | `ARCHITECTURE_REFERENCE` | Documentation only. |
| **MangoHud** | `MIT` | **Compatible** | `OPTIONAL_COMPANION` (Linux) | Retain MIT notice if config generator targets it. |
| **Bazzite** | `Apache-2.0` | **Compatible** | `ARCHITECTURE_REFERENCE` (Linux) | Preserve Apache-2.0 notices if any scripts are adapted later. |
| **Ghidra** | `Apache-2.0` + `GPL/` | **Mixed** | `OPTIONAL_COMPANION` (dev tool) | External developer tool only; never bundle. |
| **Mumble** | `BSD-3-Clause` | **Compatible** | `OPTIONAL_COMPANION` | Retain BSD-3-Clause copyright/no-endorsement clause if adapted. |
| **Feral GameMode** | `BSD-3-Clause` | **Compatible** | `ADAPTER_IMPLEMENTATION` (Linux D-Bus) | Invoke over D-Bus on Linux; no source copy needed. |
| **LibreHardwareMonitor** | `MPL-2.0` | **Weak Copyleft (File-level)** | `ADAPTER_IMPLEMENTATION` (isolated helper) | **MPL-2.0** requires any modified MPL-2.0 files to remain MPL-2.0; keep in a separate helper process/IPC boundary if used, or prefer native Windows/NVAPI/PDH APIs in Rust. |
| **EarTrumpet** | **Custom MIT + Excluded Entities** | **Non-OSI / Restrictive** | `REJECTED` (code reuse) / `ARCHITECTURE_REFERENCE` | `LICENSE` begins with an **Excluded Entities** clause restricting specific legal entities. **Do not copy code**; use Microsoft's documented Windows Core Audio COM APIs (`IAudioSessionManager2`) directly in Rust. |
| **Atlas OS** | `GPL-3.0-only` | **Incompatible (Copyleft)** | `ARCHITECTURE_REFERENCE` | Do not copy Rust (`app/`) or playbook scripts (`package/`). |
| **optimizerDuck** | `GPL-3.0` | **Incompatible (Copyleft)** | `ARCHITECTURE_REFERENCE` | Do not copy C# code; reimplement risk/backup model cleanly in Rust. |
| **HeroicGamesLauncher** | `GPL-3.0-only` | **Incompatible (Copyleft)** | `ADAPTER_IMPLEMENTATION` (subprocess/JSON) | Do not copy Electron/TS code. Calling external `legendary`/`gogdl`/`nile` CLIs or reading `installed.json` across process boundaries preserves MIT licensing. |
| **Bottles** | `GPL-3.0-only` | **Incompatible (Copyleft)** | `ARCHITECTURE_REFERENCE` (Linux) | Do not copy Python/FVS code. |
| **OBS Studio** | `GPL-2.0` | **Incompatible (Copyleft)** | `DIRECT_INTEGRATION` (`obs-websocket` v5) | Communicate over `ws://localhost:4455` (`obs-websocket`); do not link `libobs`. |
| **OpenRGB** | `GPL-2.0` | **Incompatible (Copyleft)** | `OPTIONAL_COMPANION` (TCP SDK) | Communicate over OpenRGB local TCP SDK (`127.0.0.1:6742`); do not link C++ controllers. |
| **Proton** | `Mixed (BSD-3 + LGPL-2.1 + zlib)` | **Complex (Linux)** | `DIRECT_INTEGRATION` (via Steam on Linux) | Invoked via Steam/Proton runtime on Linux; never bundled on Windows. |

---

## 2. Current `GAMING-OCD` Dependency License Check
- **Rust (`Cargo.toml`):** `serde`, `serde_json`, `thiserror`, `tokio`, `tracing`, `anyhow`, `tauri` v2 — all dual-licensed `MIT OR Apache-2.0`.
- **Frontend (`apps/desktop/package.json`):** `react` (MIT), `zustand` (MIT), `lucide-react` (ISC), `clsx` (MIT), `tailwind-merge` (MIT), `tailwindcss` (MIT), `@tauri-apps/api` (MIT/Apache-2.0).
- **Conclusion:** `GAMING-OCD` currently has a 100% permissive dependency tree (`MIT` / `Apache-2.0` / `ISC`). Maintaining process/IPC boundaries around GPL/MPL external tools keeps our core cleanly MIT-licensed.
