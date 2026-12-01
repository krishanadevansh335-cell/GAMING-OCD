# Repository Analysis: Atlas OS (`Atlas-OS/Atlas`)

- **Canonical URL:** `https://github.com/Atlas-OS/Atlas`
- **Default Branch / Inspected Commit SHA:** `main` @ `a78dd0710cb927043967a0de9ed81b508bb177d7`
- **License:** `GPL-3.0-only` ([LICENSE](https://github.com/Atlas-OS/Atlas/blob/a78dd0710cb927043967a0de9ed81b508bb177d7/LICENSE), `app/Cargo.toml`)
- **Classification:** `E. ARCHITECTURE_REFERENCE` (selected reversible tweak concepts studied only; no wholesale embedding)

---

## 1. What the Project Does
Atlas OS is a Windows modification playbook (executed via AME Wizard) paired with a newer Rust-based graphical companion (`AtlasManager` in `app/`). It removes telemetry, tunes power/scheduler settings, adjusts services, and provides desktop toggle scripts for Windows 10/11.

## 2. Actual Architecture
Atlas separates **declarative playbook definitions** from **execution scripts** and **UI orchestration**:
1. **`package/`**: Contains declarative YAML/XML playbook actions (`Executables/AtlasModules`, `Executables/AtlasDesktop`, `Images/`) packaged for AME Wizard.
2. **`app/`**: A standalone Windows-only Rust GUI (`atlas-app` v0.6.2, `edition = "2024"`, `rust-version = "1.98"`) built with Zed's `gpui` (`gpui-pre` + `gpui_windows`), `windows` v0.62, and `windows-registry` v0.100.
3. **`services/` & `tools/`**: Build scripts (`build.cmd`, `build.sh`, `tools/build/Set-AtlasVersion.ps1`) and validation suites (`tests/`).

## 3. How Main Features Work Internally
- **Declarative Tweak Catalog:** Optimizations are defined as discrete playbook steps rather than monolithic imperative scripts, making individual tweaks inspectable and reviewable.
- **Registry & Service Management:** `AtlasManager` (`app/Cargo.toml`) uses `windows-registry` and `windows` Win32 features (`Win32_System_Power`, `Win32_Security`, `Win32_Storage_FileSystem`) to inspect system state, verify compatibility, and toggle reversible desktop settings.
- **Package Verification:** Uses `ring` (cryptographic verification) and `zip` (`aes-crypto`) to validate and unpack Atlas configuration packages.

## 4. Important Source Directories & Files
- `app/Cargo.toml` — `atlas-app` Rust manifest (`AtlasManager` binary).
- `app/src/main.rs` — GUI entry point.
- `package/Executables/AtlasModules/` — Core Windows configuration modules.
- `package/Executables/AtlasDesktop/` — User-facing post-install toggle scripts.
- `tests/` — Playbook and configuration validation tests.

## 5. Main Dependencies
- Rust (`app/Cargo.toml`): `gpui-pre`, `windows` (v0.62), `windows-registry` (v0.100), `serde`, `serde_json`, `ring`, `zip`, `ureq`, `fluent-bundle`.

## 6. Communication Mechanisms
- Local in-process Win32 API calls (`windows` crate) and subprocess execution of PowerShell/batch toggles; `ureq` for checking/fetching package updates.

## 7. Security & Permission Requirements
- Requires **Administrator / TrustedInstaller-level privileges** for system-wide service disabling, Defender/security changes, and registry hive edits during playbook application.
- **GCC Risk:** Atlas modifies OS-wide defaults (including security/Defender options if user selects them). GCC must **never** adopt whole-OS playbook mutation or weaken Windows security.

## 8. License Implications
- **GPL-3.0-only**: Copyleft. Copying Rust code from `app/` or scripts from `package/` into `GAMING-OCD` (currently `MIT`) would trigger GPL-3.0 source-distribution obligations. Must be used strictly as an architectural/conceptual reference.

## 9. Useful GCC Features
- Separating **tweak/profile definitions** (data) from **execution adapters** (`platform/windows`).
- Explicit Windows build/compatibility pre-checks before applying power or service changes.

## 10. Recommended Integration Assessment (`E. ARCHITECTURE_REFERENCE`)
- **Benefit:** High conceptual value for organizing reversible Windows optimization catalogs.
- **Complexity:** Low (reference only).
- **Dependencies:** None added.
- **License / Security Implications:** Zero if no code is copied; avoids GPL-3.0 taint and avoids OS-wide privilege escalation.
- **Maintenance Burden / Performance Overhead:** None.
- **Windows / Linux Compatibility:** Windows-only concepts; Linux uses `platform/linux` (`power-profiles-daemon`).
- **Testing Requirements:** Any individual power/process tweak inspired by Atlas must have its own unit test + before/after PresentMon benchmark.

## 11. What Should Not Be Copied
- Wholesale Windows debloating scripts, Defender/security-weakening tweaks, `gpui` UI framework, or GPL-3.0 code.

## 12. Known Limitations
- Targets OS-wide persistent modification rather than per-game, session-scoped reversible Game Mode.

## 13. Evidence & Source References
- `https://github.com/Atlas-OS/Atlas` @ `a78dd0710cb927043967a0de9ed81b508bb177d7` (`main`)
- Inspected files: `LICENSE`, `app/Cargo.toml`, `package/Executables/`
