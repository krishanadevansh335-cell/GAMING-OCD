# `gcc-gamemode` CLI JSON Contract (v1)

`gcc-gamemode` (`crates/gcc-gamemode-cli`) provides a stable, machine-readable JSON stdout contract over the `platform/windows` Game Mode engine so external consumers (such as a C# Playnite `GenericPlugin` hooking `OnGameStarted` / `OnGameStopped`) can share the exact same Rust core as the Tauri 2 desktop app.

---

## Exit Codes
| Code | Meaning |
| :--- | :--- |
| `0` | Success (including idempotent `resume` when no active session exists) |
| `2` | Invalid arguments / missing required flag |
| `3` | Runtime or Windows API failure |

Every response (success or error) emits a single JSON object on `stdout` with `"schema_version": 1`.

---

## Subcommands

### 1. `gcc-gamemode suspend --game-pid <pid> --game-exe <name.exe>`
Freezes non-whitelisted background processes (respecting `%LOCALAPPDATA%\gaming-ocd\config.json` `keep_running` including Discord, Steam, and Mumble) and persists `suspended_session.lock`.
```json
{
  "schema_version": 1,
  "status": "suspended",
  "game_pid": 12345,
  "game_exe": "r5apex_dx12.exe",
  "suspended_pids": [4100, 4212],
  "suspended_count": 2
}
```

### 2. `gcc-gamemode resume`
Resumes all processes recorded in `suspended_session.lock` in reverse order and removes the lockfile. Idempotent when idle.

> **External Consumer Crash-Recovery Rule:** External callers (such as a Playnite `GenericPlugin`) **must** invoke `gcc-gamemode resume` once unconditionally on their own startup (`OnApplicationStarted`) in addition to `OnGameStopped`, so any orphaned session left by an unexpected launcher crash is immediately thawed.
```json
{
  "schema_version": 1,
  "status": "resumed",
  "resumed_pids": [4100, 4212],
  "resumed_count": 2
}
```

### 3. `gcc-gamemode dry-run --game-exe <name.exe> [--game-pid <pid>]`
Previews which processes would be suspended without modifying any process state.
```json
{
  "schema_version": 1,
  "status": "dry_run",
  "game_exe": "r5apex_dx12.exe",
  "would_suspend_count": 12,
  "protected_count": 48,
  "would_suspend": [{ "pid": 4100, "exe": "OneDrive.exe" }]
}
```

### 4. `gcc-gamemode status`
Reports `"active"` (with `game_pid`, `game_exe`, `suspended_pids`) or `"idle"`.

### 5. `gcc-gamemode config`
Outputs the active `config.json` path and `keep_running` list.

### Error Envelope (Exit Codes `2` or `3`)
```json
{
  "schema_version": 1,
  "status": "error",
  "code": "MISSING_GAME_PID",
  "message": "Usage: gcc-gamemode suspend --game-pid <pid> --game-exe <name.exe>"
}
```
