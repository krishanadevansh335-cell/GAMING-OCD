# `gcc-gamemode` CLI JSON Contract (v2)

`gcc-gamemode` (`crates/gcc-gamemode-cli`) exposes the unified `GameSession` lifecycle (`IDLE → PREPARING → RUNNING → RECOVERING → IDLE`) over a machine-readable JSON stdout contract so Playnite and Tauri share the exact same Rust engine.

---

## Exit Codes
| Code | Meaning |
| :--- | :--- |
| `0` | Success (including idempotent `stop` / `resume` / `recover` when idle) |
| `2` | Invalid arguments / missing required flag |
| `3` | Runtime, conflict, or Windows API failure |

Every response emits a single JSON object on `stdout` with `"schema_version": 2`.

---

## Unified Session Subcommands

### 1. `gcc-gamemode start --game-pid <pid> --game-exe <name.exe> [--game-id <id>] [--owner <playnite|cli>] [--priority <normal|above_normal|high>] [--no-power]`
Starts a unified `GameSession`: checks for conflicting live sessions, records prior power scheme & PID creation time in `session_journal.json`, switches power plan on AC (unless `--no-power` or on battery), applies requested priority (`normal` default), freezes non-whitelisted background processes, and returns:
```json
{
  "schema_version": 2,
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
Unconditionally stops and rolls back the active session (resumes processes, restores prior power scheme & priority, removes `session_journal.json`). Idempotent when idle.

### 3. `gcc-gamemode recover`
**Safe for Playnite `OnApplicationStarted`:** Checks `session_journal.json` and verifies PID + process creation time. If the owning session/game is still alive, returns `"status": "active_preserved"` without touching anything; only recovers genuinely stale/crashed sessions (`"status": "recovered"` or `"idle"`).

### 4. `gcc-gamemode status`
Reports current `session_id`, `state`, `owner`, `game_pid`, `game_exe`, and `suspended_pids`.

### 5. Legacy/Granular Subcommands (`dry-run`, `suspend`, `resume`, `config`)
Preserved for diagnostics and compatibility (`resume` delegates to full session rollback when `session_journal.json` is present).
