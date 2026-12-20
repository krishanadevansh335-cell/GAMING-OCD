# Trusted Uninstaller CLI Architecture Analysis

> Source: `c:\Users\SUNNY\OneDrive\Desktop\project-kisu\trusted-uninstaller-cli` (`Ameliorated-LLC/trusted-uninstaller-cli`, MIT License)

## 1. Overview, Languages, and Projects
- **Language & Runtime:** C# 8 on .NET Framework `v4.7.2` (`x64` / `Single File`).
- **License:** MIT License (`LICENSE.md`, Copyright (c) Ameliorated LLC).
- **Solutions & Projects:**
  - `TrustedUninstaller.sln` (main solution), `Core\Helper\client-helper.sln`
  - `TrustedUninstaller.CLI\TrustedUninstaller.CLI.csproj` (`Exe`)
  - `TrustedUninstaller.Shared\TrustedUninstaller.Shared.csproj` (`Library`, `AllowUnsafeBlocks=true`)
  - `ManagedWimLib\ManagedWimLib.csproj`, `Core`, `Interprocess`

## 2. Entry Point & Playbook Execution Engine
- **Entry Point (`TrustedUninstaller.CLI\CLI.cs`):** `CLI.Main(string[] args)`
  - Handles `Interprocess` sub-invocation via `CLI.ParseArguments(args)` → `InterLink.InitializeConnection(...)`.
  - Enforces Administrator privileges via `WinUtil.IsAdministrator()`.
  - Deserializes the playbook via `AmeliorationUtil.DeserializePlaybook(Path.GetFullPath(args[0]))` and checks `<Playbook>\Configuration` for YAML files.
  - Extracts embedded `resources` and checks playbook requirements (`Requirements.Internet`, `Requirements.UCPDDisabled`, Defender toggles).
- **YAML Parser (`TrustedUninstaller.Shared\Parser\PlaybookParser.cs`):**
  - Uses `YamlDotNet.Serialization.DeserializerBuilder` with `CamelCaseNamingConvention` and tag mappings (`!task`, `!file`, `!service`, `!registryKey`, `!registryValue`, `!appx`, `!systemPackage`, `!scheduledTask`, `!run`, `!powerShell`, `!cmd`, `!taskKill`, `!software`, `!download`, `!writeStatus`, `!status`).
  - `TaskActionResolver` (`TrustedUninstaller.Shared\Parser\TaskActionResolver.cs`) resolves `ITaskAction` nodes by YAML tag.
- **Execution Engine (`TrustedUninstaller.Shared\AmeliorationUtil.cs`):**
  - `AmeliorationUtil.RunPlaybook(...)` executes `UninstallTask` items (`TrustedUninstaller.Shared\Tasks\UninstallTask.cs`), each containing `Actions : List<ITaskAction>` with `RunTask(Output.OutputWriter)` and `RunTaskOnMainThread(Output.OutputWriter)`.

## 3. Privilege Elevation / TrustedInstaller Handling
- In `CLI.cs` (lines 233-237), when `!WinUtil.IsTrustedInstaller()`, `CLI.Main` spawns a child process elevated to TrustedInstaller via:
  `InterLink.LaunchNode(TargetLevel.Administrator, arguments => NativeProcess.StartProcessAsTI(Win32.ProcessEx.GetCurrentProcessFileLocation(), arguments), Level.TrustedInstaller, Mode.TwoWay, ...)`
- `TrustedUninstaller.Shared\NativeProcess.cs`: `NativeProcess.StartProcessAsTI(string path, string arguments)` (line 104).
- `TrustedUninstaller.Shared\ProcessPrivilege.cs`: handles process privilege adjustments.

## 4. Action Implementations (`TrustedUninstaller.Shared\Actions\`)
- **Registry:** `RegistryKeyAction.cs`, `RegistryValueAction.cs`
- **Service:** `ServiceAction.cs`
- **AppX & Packages:** `AppxAction.cs`, `SystemPackageAction.cs`, `SoftwareAction.cs`
- **Files & Tasks:** `FileAction.cs`, `ScheduledTaskAction.cs`
- **Commands:** `CmdAction.cs`, `RunAction.cs`, `PowershellAction.cs`, `TaskKillAction.cs`

## 5. State Recording, Rollback, and Logging
- **Rollback/Recovery:** **No dedicated rollback/backup/restore engine** exists in `trusted-uninstaller-cli` (`UninstallTask.Update()` is commented out). Upgrade applicability uses `onUpgrade` / `onUpgradeVersions` in `AmeliorationUtil.IsApplicable(...)`.
- **Logging:** `Output.OutputWriter` (`Core`), `InterLink.InterMessageReporter`, and `InterLink.InterProgress`.
- **Error Handling:** `ITaskAction.GetDefaultErrorAction()`, `GetRetryAllowed()`, `ErrorString()`; `CLI.cs` shuts down the TI node via `InterLink.ShutdownNode(Level.TrustedInstaller)` on completion/error.
