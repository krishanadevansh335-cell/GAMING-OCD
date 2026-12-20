# WinUtil Tweak & Operation Analysis

> Source: `c:\Users\SUNNY\OneDrive\Desktop\project-kisu\winutil` (`config/tweaks.json`, `functions/public/`, `functions/private/`)

## 1. Operation Categories & Exact Implementations

| Category | Function / Tweak ID | Source File | System Effect | Undo / Reversibility |
| :--- | :--- | :--- | :--- | :--- |
| **Registry** | `Set-WinUtilRegistry` / `WPFTweaksActivity` | `functions/private/Set-WinUtilRegistry.ps1`, `config/tweaks.json` | Sets `HKLM:\SOFTWARE\Policies\Microsoft\Windows\System\PublishUserActivities` = `0` (`DWord`) | `OriginalValue: "<RemoveEntry>"` (deletes value via `Remove-ItemProperty`) |
| **Service** | `Set-WinUtilService` | `functions/private/Set-WinUtilService.ps1` | Uses `Set-Service -StartupType` (or `sc.exe config <name> start= delayed-auto` on PS < 7) | Reverts to static `OriginalType` if current `StartType` matches tweak's `StartupType` |
| **Windows Update (Security)** | `Invoke-WPFUpdatessecurity` | `functions/public/Invoke-WPFUpdatessecurity.ps1` | Disables driver offering, sets `BITS`/`wuauserv` to `Manual` and `UsoSvc` to `Automatic`, configures update deferrals | Static/manual |
| **Windows Update (Disable)** | `Invoke-WPFUpdatesdisable` | `functions/public/Invoke-WPFUpdatesdisable.ps1` | Sets `NoAutoUpdate=1`, `AUOptions=1` under `HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU`; disables `BITS`/`wuauserv`/`UsoSvc`; clears `C:\Windows\SoftwareDistribution\*` | **High Risk** (disables Windows Update; reject for GCC) |
| **Power Plan (Ultimate)** | `Invoke-WPFUltimatePerformance` | `functions/public/Invoke-WPFUltimatePerformance.ps1` | Runs `powercfg /duplicatescheme e9a42b02-d5df-448d-aa00-03f14749eb61` and `powercfg /setactive $guid` | `powercfg /restoredefaultschemes` |
| **Hibernation** | `WPFTweaksHiber` | `config/tweaks.json` | Sets `HibernateEnabled=0` and runs `powercfg.exe /hibernate off` | `UndoScript`: `powercfg.exe /hibernate on` |
| **Package Install** | `Invoke-WPFInstall` | `functions/public/Invoke-WPFInstall.ps1`, `Install-WinUtilProgramWinget.ps1`, `Install-WinUtilProgramChoco.ps1` | Installs packages defined in `config/applications.json` via `winget` or `choco` | Uninstall via `winget`/`choco` |

## 2. Key Takeaways for GCC
- **Do not copy** `Invoke-WinUtilScript` (`[scriptblock]::Create(...)` arbitrary script execution) or `Invoke-WPFUpdatesdisable`.
- **Improve on WinUtil's undo model:** WinUtil's undo relies on static `OriginalValue`/`OriginalType` in JSON rather than capturing the user's actual pre-tweak state. GCC should capture a **dynamic pre-change snapshot** before applying any tweak.
