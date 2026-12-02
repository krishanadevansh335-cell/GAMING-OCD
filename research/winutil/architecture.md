# WinUtil Architecture Analysis

> Source: `c:\Users\SUNNY\OneDrive\Desktop\project-kisu\winutil` (`ChrisTitusTech/winutil`, MIT License)

## 1. Overview, Languages, and Frameworks
- **Languages & UI:** PowerShell (Windows PowerShell 5.x and PowerShell 7+) with a **WPF** GUI (`xaml/inputXML.xaml`) running on a dedicated STA runspace (`scripts/main.ps1`).
- **License:** MIT License (`LICENSE`, Copyright (c) 2022 CT Tech Group LLC).
- **Entry Points:**
  - `scripts/start.ps1`: Main entry point. Accepts `-Config`, `-Preset` (`Standard`, `Minimal`, `Advanced`), and `-Offline`. Handles elevation, initializes the `$sync` synchronized hashtable, and sets up logging at `$env:LocalAppData\winutil\logs\winutil_<timestamp>.log`.
  - `scripts/main.ps1`: Supports headless execution when `$Preset` or `$Config` is provided (`Invoke-WinUtilAutoRun`), or launches the WPF UI on `$sync.UIRunspace` (`Start-WinUtilUserInterface`).
- **Build & Release Pipeline:**
  - `Compile.ps1`: Concatenates `scripts/start.ps1`, `functions/**/*.ps1`, `config/*.json` (embedded as `$sync.configs.<name>`), `config/icons/*.png` (base64-encoded into `$sync.configs.icons`), `xaml/inputXML.xaml` (`$inputXML`), `tools/autounattend.xml` (`$WinUtilAutounattendXml`), and `scripts/main.ps1` into a single standalone `winutil.ps1`.
  - `.github/workflows/pre-release.yaml` (plus `compile-check.yaml`, `unittests.yaml`): Runs `tools/devdocs-generator.ps1`, executes `Compile.ps1`, and builds/releases `winutil.ps1`.

## 2. Backend Architecture & Execution Flow
- **Manifests (`config/`):**
  - `tweaks.json`: Keyed by tweak ID (e.g., `WPFTweaksActivity`, `WPFTweaksHiber`). Contains `Content`, `Description`, `category`, `panel`, and optional `registry`, `service`, `InvokeScript`, `UndoScript`, `appx`, and `link`.
  - `applications.json`: Keyed by app ID (prefixed with `WPFInstall` during `Compile.ps1`), with `category`, `choco`, `winget`, `content`, `description`, `link`, `foss`.
  - `preset.json`: Named arrays (`Standard`, `Minimal`, `Advanced`, `AppxDefault`) of tweak/appx keys.
  - Other manifests: `appx.json`, `feature.json`, `dns.json`, `themes.json`, `appnavigation.json`.
- **Execution Flow (UI → System Modification):**
  1. UI runs on STA runspace `$sync.UIRunspace`; shared state lives in `$sync` (`[Hashtable]::Synchronized(@{})`).
  2. Clicking "Run Tweaks" invokes `Invoke-WPFtweaksbutton` (`functions/public/Invoke-WPFtweaksbutton.ps1`), which queues work onto a background runspace pool via `Start-WinUtilJob`.
  3. `WPFTweaksRestorePoint` (if selected) runs first, followed by DNS (`Set-WinUtilDNS`) if configured, then each selected tweak via `Invoke-WinUtilTweaks` (`functions/private/Invoke-WinUtilTweaks.ps1`).
  4. `Invoke-WinUtilTweaks` dispatches to `Set-WinUtilService`, `Set-WinUtilRegistry`, and `Invoke-WinUtilScript` (`[scriptblock]::Create(...)`).

## 3. Privilege & Elevation Model
- `scripts/start.ps1` enforces `FullLanguage` mode and checks `WindowsPrincipal.IsInRole(Administrator)`.
- If not elevated, it serializes `$PSBoundParameters` + `$PSCommandPath` (or remote download fallback) into a base64-encoded `-EncodedCommand` via `New-WinUtilElevationCommand` and relaunches with `Start-Process ... -Verb RunAs` (using `wt.exe` if available for GUI, or `pwsh`/`powershell -Wait -PassThru` for headless `-Config`/`-Preset` runs).

## 4. State Recording, Restore Points, and Undo Behavior
- **Restore Points:** Handled as a tweak (`WPFTweaksRestorePoint` in `config/tweaks.json`), which sets `HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\SystemRestore\SystemRestorePointCreationFrequency` to `0` (`OriginalValue`: `1440`) and runs its `InvokeScript` to create a restore point.
- **Undo Behavior:** **Applies static/default values from `config/tweaks.json`, NOT a dynamically captured pre-tweak snapshot.**
  - `Invoke-WPFundoall` (`functions/public/Invoke-WPFundoall.ps1`) calls `Invoke-WinUtilTweaks <key> -undo $true`.
  - `-undo $true` reads `OriginalValue` (for `registry`, where `<RemoveEntry>` deletes the value via `Remove-ItemProperty`), `OriginalType` (for `service`), and `UndoScript` (for scripts).
  - For services, `KeepServiceStartup = $true` checks that the service's current `StartType` matches the tweak's `StartupType` before reverting to `OriginalType`.
