# Windows API & Subsystem Mapping for GCC

> Maps researched capabilities from WinUtil, AtlasOS, Trusted Uninstaller, and Bazzite to native Windows APIs and GCC modules.

| Capability | Source Reference | Windows Native API / Mechanism | Target GCC Module |
| :--- | :--- | :--- | :--- |
| **Registry Read/Write/Delete** | WinUtil (`Set-WinUtilRegistry`), Atlas (`Atlas.Registry`), TU (`RegistryValueAction`) | `windows` crate (`Win32::System::Registry`: `RegOpenKeyExW`, `RegQueryValueExW`, `RegSetValueExW`, `RegDeleteValueW`) | `platform/windows` (`RegistryAdapter`) |
| **Service Startup & State** | WinUtil (`Set-WinUtilService`), Atlas (`Atlas.Services`), TU (`ServiceAction`) | `Win32::System::Services` (`OpenSCManagerW`, `OpenServiceW`, `ChangeServiceConfigW`, `QueryServiceConfigW`) | `platform/windows` (`ServiceAdapter`) |
| **Power Plans** | WinUtil (`Invoke-WPFUltimatePerformance`), Atlas | `Win32::System::Power` (`PowerGetActiveScheme`, `PowerSetActiveScheme`, `PowerDuplicateScheme`) | `platform/windows` (existing + `ConfigurationEngine`) |
| **System Restore Points** | WinUtil (`WPFTweaksRestorePoint`) | WMI `root\default:SystemRestore` (`CreateRestorePoint`) or `SRSetRestorePointW` | `gcc-recovery` / `platform/windows` |
| **Package Management** | WinUtil (`Install-WinUtilProgramWinget`) | `winget` CLI (`winget install --id ... --exact --silent`) or Windows Package Manager COM API | `gcc-library` / `PackageEngine` |
| **AppX Management** | Atlas (`Atlas.Appx`), TU (`AppxAction`) | `Windows.Management.Deployment.PackageManager` (WinRT) or PowerShell `Get-AppxPackage` / `Remove-AppxPackage` | `platform/windows` (`AppxAdapter`) |
| **Scheduled Tasks** | TU (`ScheduledTaskAction`) | Task Scheduler COM (`ITaskService`) | `platform/windows` (`TaskSchedulerAdapter`) |
| **Elevation / UAC** | WinUtil (`start.ps1`), Atlas (`app/src/platform.rs`) | `ShellExecuteW` with `runas` verb; token integrity check via `GetTokenInformation` | `gcc-core` / `platform/windows` |
| **Game Mode / Session** | Bazzite (`gamescope`, `gamemoded`, `bees`) | `WaitForSingleObject`, `NtSuspendProcess`, `SetPriorityClass`, NVAPI, `PresentMon` ETW | `gcc-game-mode`, `gcc-telemetry` (existing) |
