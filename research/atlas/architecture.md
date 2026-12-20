# AtlasOS Architecture Analysis

> Source: `c:\Users\SUNNY\OneDrive\Desktop\project-kisu\Atlas` (`Atlas-OS/Atlas`, GPL-3.0-only)

## 1. Overview, Languages, and Frameworks
- **License:** GNU General Public License v3.0 (`LICENSE`, `app/Cargo.toml` → `license = "GPL-3.0-only"`). **Note:** GPL-3.0-only means code cannot be copied into MIT/Apache-2.0 crates without relicensing; study patterns only.
- **Atlas Manager (`app/`):** Rust (Edition 2024, `rust-version = "1.98"`) using **GPUI** (vendored `gpui-pre` / `gpui-pre-windows` v0.3.13 + `accesskit_windows`), Fluent localization (`fluent-bundle`), and Win32 APIs (`windows` crate v0.62). Entry point: `app/src/main.rs`.
- **Backend / Package (`package/Executables/AtlasModules/`):**
  - **PowerShell 5.1/7:** 19 domain modules under `Scripts/Modules/` (`Atlas.Core`, `Atlas.State`, `Atlas.InstallState`, `Atlas.Registry`, `Atlas.Services`, `Atlas.Appx`, `Atlas.Toggles`, `Atlas.Tweaks`, etc.).
  - **Native C#:** `Scripts/Modules/Atlas.Core/Native/Atlas.Native.cs` (2,452 lines), compiled at runtime once per PowerShell process via `Initialize-AtlasNativeType` into a random, from-birth-ACL'd directory (never `%TEMP%`).
- **Build & Testing:** `build.cmd` / `build.sh` → `tools/build/Build-Package.ps1`; Pester tests under `tests/Atlas.*.Tests.ps1`; Rust model tests under `app/src/model/tests/`.

## 2. Backend Architecture & Execution Flow
1. **Atlas Manager (`app/src/`):** `AppModel` (`app/src/model.rs`) and `app/src/flow.rs` drive a 4-step state machine (**Get ready** → **Your choices** → **Windows Security** → **Install**). Downloads `.atlaspkg`, verifies size/digest, unpacks into `%LOCALAPPDATA%\AtlasOS\App\Packages\<version>_<digest>`.
2. **Front Door (`Scripts/Entry/Install-Atlas.ps1`):** Launched elevated by Atlas Manager. Validates `package/atlas.json`, copies files to a protected staging folder (Administrators + SYSTEM only), writes `request.json`, and invokes the TrustedInstaller broker.
3. **Two-Phase Session (`Scripts/Install/Invoke-AtlasInstallSession.ps1`):**
   - `-Phase Capture`: Reads `request.json`, resolves mode (`Fresh`, `Upgrade`, `Reapply`, `Rebase`) from `%windir%\AtlasOS\state.json`, records validated options.
   - `-Phase Run`: Binds the installing user's identity, commits captured state, and executes `Entry\Invoke-AtlasInstall.ps1`.
4. **Install Plan (`Scripts/Install/Install-Plan.ps1`):** `Get-AtlasInstallPlan` returns ordered steps with `Key`, `Modes`, `ChooseAgainModes`, and `Replay` (`Once` vs `Always`).

## 3. Privilege & TrustedInstaller Broker
- **Broker (`Scripts/Entry/Invoke-AtlasTrustedInstallerBroker.ps1`):**
  - Accepts only a **closed set of operations**: `ValidateSet('Toggle', 'ResetServices', 'Install', 'CbsRetry')`.
  - Validates identifiers with strict regex: `^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$`.
  - For `Toggle`, looks up `Get-AtlasToggleDefinition` (`Toggles/<Category>/<Name>.psd1`) and verifies `Elevation -ceq 'TrustedInstaller'`.
  - For `Install`, verifies that `Invoke-AtlasInstallSession.ps1` and its staging root are owned/writable only by trusted principals (Administrators/SYSTEM), preventing arbitrary script execution.

## 4. Machine State, Recovery & Logging
- **Machine State (`Scripts/Modules/Atlas.State/Atlas.State.psm1`):** `%windir%\AtlasOS\state.json` (schema v1, mutex `Global\AtlasOS.State.v1`), replaced atomically. Atlas Manager reads it but never writes it.
- **Active Install State (`Scripts/Modules/Atlas.InstallState/Atlas.InstallState.psm1`):** `%windir%\AtlasOS\Install\active.json` (mutex `Global\AtlasOS.InstallState.v1`) tracks `transactionId`, `completedSteps`, and `lastError` for resumable installs.
- **Recovery:** `Rebase` mode (`Checkpoint/RebaseRecovery`) restores service backups and recorded choices after Windows feature updates; `Restore-AtlasServiceDefaults.ps1` / `Invoke-AtlasResetServices.ps1` restore services from `ToggleDefaults`, `WindowsBackup`, or `AtlasBackup`.
- **Logging:** Phase logs written to `%windir%\AtlasModules\Logs\install\<UTC>-install-<phase>.log` (reparse-point checked).
