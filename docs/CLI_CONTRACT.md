# `gcc-gamemode` CLI JSON Contract (v3)

`gcc-gamemode` (`crates/gcc-gamemode-cli`) exposes the unified `GameSession` lifecycle (`IDLE → PREPARING → RUNNING → RECOVERING → IDLE`) over a machine-readable JSON stdout contract so Playnite and Tauri share the exact same Rust engine.

---

## Exit Codes
| Code | Meaning |
| :--- | :--- |
| `0` | Success (including idempotent `stop` / `resume` / `recover` when idle) |
| `2` | Invalid arguments / missing required flag |
| `3` | Runtime, conflict, or Windows API failure |

Every response emits a single JSON object on `stdout` with `"schema_version": 3`. Version 3 adds the optional `--owner-pid` start argument so short-lived CLI processes can record the long-lived session owner.

---

## Unified Session Subcommands

### 1. `gcc-gamemode start --game-pid <pid> --game-exe <name.exe> [--game-id <id>] [--owner <playnite|cli>] [--owner-pid <pid>] [--priority <normal|above_normal|high>] [--no-power]`
Starts a unified `GameSession`, checks for a conflicting live session and records process identities in `session_journal.json`. `--owner-pid` identifies the long-lived caller (for example Playnite); when omitted, the CLI process is recorded. Current system mutations are reported in the operation list and may be disabled pending safety verification. The command returns:
```json
{
  "schema_version": 3,
  "status": "running",
  "session_id": "gcc-12345-1733100000",
  "state": "RUNNING",
  "game_pid": 12345,
  "game_exe": "r5apex_dx12.exe",
  "suspended_pids": [4100, 4212],
  "suspended_count": 2,
  "operations": [
    { "operation": "power_plan", "status": "applied", "detail": "..." },
    { "operation": "process_suspend", "status": "applied", "detail": "..." }
  ]
}
```

### 2. `gcc-gamemode stop`
Explicitly stops and rolls back the active session (resumes journaled processes, restores prior power scheme & priority, removes `session_journal.json`). Idempotent when idle. This is the only unconditional stop command.

### 3. `gcc-gamemode recover`
**Safe for Playnite `OnApplicationStarted`:** Checks the recorded game PID and process creation time. If the game is still alive, returns `"status": "active_preserved"` without touching anything, even if the short-lived CLI or manager process has exited. Only recovers a stopped game or a stale/reused PID (`"status": "recovered"` or `"idle"`).

### 4. `gcc-gamemode status`
Reports current `session_id`, `state`, `owner`, `game_pid`, `game_exe`, and `suspended_pids`.

### 5. Legacy/Granular Subcommands (`dry-run`, `suspend`, `resume`, `config`)
`resume` is a safe recovery alias: it preserves a live journal, recovers a stale journal, and resumes a legacy lockfile only when no unified journal exists. Use `stop` for an explicit unconditional rollback. `suspend` remains a legacy diagnostic command.
