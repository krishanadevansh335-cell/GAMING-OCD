# GCC Windows Configuration Engine — Design

## 1. Architectural Placement
Add a dedicated **Windows Configuration Engine** (`gcc-config` or module within `gcc-core` + `platform/windows`) alongside GCC's existing crates (`gcc-library`, `gcc-launcher`, `gcc-game-mode`, `gcc-telemetry`, `gcc-compatibility`, `gcc-routing`, `gcc-database`).

**Lifecycle Separation Rule:**
- **Installation / System Configuration** (explicit user action, persisted) ≠ **Persistent Optimization** (startup/power preferences) ≠ **Temporary Game Mode** (session-only, reverted on game exit).

## 2. Core Components
1. **Declarative Tweak Catalog (`data/windows_tweaks.json`):** Typed definitions of every allowed operation (never arbitrary scripts from UI).
2. **Capability & Prerequisite Detector:** Checks Windows build, edition, elevation level, and hardware/driver dependencies before exposing a tweak.
3. **Privilege & Broker Layer:** Standard UI runs unprivileged; elevated operations dispatch only closed-set, typed operation IDs (inspired by AtlasOS's `Invoke-AtlasTrustedInstallerBroker.ps1`).
4. **Dry-Run Engine:** Evaluates current system state vs. desired state and produces a diff preview without mutating anything.
5. **State Snapshot & Recovery Journal:** Captures the **actual pre-change value** (registry value/absence, service `StartType`, power scheme GUID) into a mutex-protected JSON journal before applying.
6. **Apply & Verification Engine:** Applies each operation via native Rust `windows` crate APIs, then re-queries the OS to verify the desired state was achieved.
7. **Rollback Engine:** Restores exact pre-change snapshots in reverse order (or triggers a Windows System Restore point).
8. **Profile Import/Export & Audit Log:** Exports/imports selected tweak IDs and logs every action with timestamp, previous state, new state, and verification result.
