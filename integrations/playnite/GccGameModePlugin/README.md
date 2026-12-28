# GAMING-OCD Game Mode for Playnite

This GenericPlugin forwards Playnite game lifecycle events to the shared Rust
`gcc-gamemode` CLI. It does not implement process suspension, power changes, or
other Game Mode behavior in C#.

## Build

The plugin targets Playnite's .NET Framework 4.6.2 SDK and uses the
`Playnite.SDK.dll` from the installed Playnite directory. Install MSBuild with
the .NET Framework 4.6.2 targeting pack, Rust, and the Windows MSVC build tools.

```powershell
$env:PLAYNITE_INSTALL_DIR = 'C:\Program Files\Playnite'
./Build-PlaynitePlugin.ps1
```

The script builds `gcc-gamemode.exe` in Release mode and packages it beside the
plugin assembly and mandatory `extension.yaml`. Copy the package into a
dedicated directory under Playnite's `Extensions` folder. Do not copy
`Playnite.SDK.dll`; Playnite provides that assembly.

## Behavior

- On Playnite startup, `gcc-gamemode resume` performs stale-only recovery. A
  running game session is preserved.
- On game start, the plugin passes the verified process ID, executable name,
  Playnite game ID, and Playnite process ID to `gcc-gamemode start`.
- On game stop, it calls the explicit `stop` command only when this plugin
  successfully started the session.
- If the CLI is absent, the process ID cannot be verified, or the command
  fails, the plugin logs the failure and leaves the game running.

The Rust CLI still has automatic process suspension, power-plan changes, and
process-priority changes disabled pending the session-safety and Windows
runtime verification milestones. This plugin therefore does not imply that
those optimizations are active.
