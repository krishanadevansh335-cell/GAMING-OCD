# Game launch engine design

One service owns launch validation, dispatch, status, process monitoring and session events.

```text
LaunchRequest -> lookup GCC game/actions -> validate installation -> provider dispatch
  -> LaunchDisposition::{Started{pid, identity}, HandedOff{client}, Unsupported, Failed}
  -> attach monitor only for Started -> SessionStarted/SessionEnded events
```

Use `Command::new(path).args(args)` for process execution. Launch addresses/URIs are a typed enum, never stored under `executable_path`. For Steam, Heroic and Epic, prefer registered protocol or official launcher handoff. A successful URI open means only “handed off”; it does not prove the game launched. Launch args, environment and working directory are user settings with validation and visible errors. Cancellation/timeouts apply to discovery and external tool queries, not arbitrary shell commands.

Per-game profile selection is declarative and reversible; never automatically change anti-cheat/security settings.
