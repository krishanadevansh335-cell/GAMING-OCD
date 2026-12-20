# GAMING CONTROL CENTER Architecture

## Product scope

GAMING CONTROL CENTER (GCC) is a local desktop library and session manager. The first supported release targets Windows 11. Linux support remains a separate platform milestone. Existing Bazzite and dual-boot code stays in the repository, but it is outside the Windows release acceptance criteria.

GCC delegates installation, authentication, ownership checks, DRM, and anti-cheat behavior to the game or its official launcher. It does not patch game binaries, impersonate another operating system, or work around anti-cheat restrictions.

## System boundaries

```text
React + TypeScript UI
        │ typed Tauri commands
        ▼
Tauri application services
        │
        ├── gcc-core          domain types and errors
        ├── gcc-library       store adapters and discovery
        ├── gcc-launcher      launch strategies and session handoff
        ├── gcc-game-mode     reversible process/session behavior
        ├── gcc-database      local SQLite persistence
        ├── gcc-telemetry     hardware and frame metrics (partial)
        ├── gcc-compatibility compatibility records (data wiring planned)
        └── platform/windows  Windows APIs
                platform/linux  Linux APIs, future release scope
```

The UI calls Tauri commands through typed frontend services. Tauri commands validate inputs and delegate to Rust services. Platform-specific APIs stay behind `platform/windows` or `platform/linux`. Store integrations return normalized GCC game records and isolated errors so one unavailable launcher does not block other results.

## Modules and current implementation

| Module | Responsibility | Current status |
| --- | --- | --- |
| `apps/desktop/src` | React/TypeScript pages, state, and Tauri services | Shell, library, audio, streaming, performance, settings, and compatibility views exist |
| `apps/desktop/src-tauri` | Desktop lifecycle and IPC registration | Tauri 2 commands cover games, performance, recording, rooms, audio, and OS routing |
| `crates/gcc-core` | Shared game, platform, target, and error types | Implemented, with the game data model still being extended |
| `crates/gcc-library` | Store-specific discovery | Steam, Windows Epic manifests, and Heroic-managed Epic/GOG installs are scanned. Manual and local discovery are not implemented |
| `crates/gcc-launcher` | Launch and game-session handoff | Steam URI and direct executable strategies exist. Store protocol launches are handed to the registered client by the desktop command |
| `crates/gcc-game-mode` | Session and reversible process management | Windows process suspension/recovery and configuration exist. Hardware-aware power automation is not complete |
| `crates/gcc-database` | SQLite persistence | Versioned schema and transactional scan upserts for games, external IDs, installations, launch configs, profiles, preferences, sessions, performance samples, and integration status. Favorite values survive rescans; UI writes and fuller user-managed library state remain to be connected |
| `crates/gcc-telemetry` | Hardware and frame metrics | Data types exist. GPU sensors and PresentMon-backed frame metrics are not wired |
| `crates/gcc-compatibility` | Compatibility facts and recommendations | Record types exist. The page still needs a real, sourced catalog integration |
| `crates/gcc-config` | Windows configuration catalog and safety checks | Catalog validation and power-plan operations exist |
| `crates/gcc-routing` | Operating-system handoff | Interface exists. Boot-manager scheduling is pending |
| `platform/windows` | Windows audio, process, power, registry, and NVIDIA adapters | Implemented in several areas, with incomplete sensor/session integration |
| `platform/linux` | Linux/Bazzite adapter | Minimal stub. Keep outside Windows MVP acceptance |

The desktop also contains voice rooms, screen sharing, recording, OBS detection, and memory cleanup from earlier product work. They remain separate services. The current project prompt excludes custom voice development and memory-cleaner performance claims, so these features are not a foundation for the Windows MVP roadmap. Do not describe memory cleanup as an FPS improvement.

Automatic process suspension, Game Mode power-plan switching, and priority changes are disabled pending recovery hardening. Recovery now keeps the journal when a resume or restore operation fails, so the next startup can retry instead of silently treating recovery as complete. Store protocol launches report handoff status without claiming a tracked game process.

## Library and launch flow

1. Each store adapter scans its own local installation data and returns games with a stable GCC ID, store ID, installation directory, store, launcher, and launch strategy.
2. Discovery failures are reported per adapter. A failed store scan does not discard successful results from other stores.
3. The library merges duplicate installations without treating a display name or executable path as a permanent identity.
4. GCC launches through a documented or registered store protocol when available. A direct executable is used only for local games or a platform that supports it.
5. The launch service tracks the game process and session where the platform exposes enough information. Otherwise, it reports the handoff without claiming that session tracking succeeded.

Game records should carry distinct `store` and `launcher` fields. For example, an Epic game installed by Heroic is an Epic title whose launcher is Heroic. Launcher-specific configuration must not replace the title's storefront identity.

## Persistence

SQLite is the local source of truth for user-managed data. Store scanners remain responsible for installed-state discovery. The first schema and scanner upserts are in place; database records can hold profiles, preferences, sessions, and performance samples. Hidden state, custom collections, playtime, last played, and broken-install flags still need implementation.

Use migrations, transactions, and stable GCC identifiers. A scan refresh must not erase user preferences. Database failure leaves read-only discovery usable and reports the persistence error in the desktop process log.

## Platform integration rules

- Implement each storefront behind an independent adapter with declared capabilities and per-adapter errors.
- Prefer official or documented APIs, registered protocols, and the launcher's own supported tools.
- Keep authentication and ownership in the original launcher. GCC must not read or store launcher credentials unless an official integration requires an explicit, documented flow.
- Use argument-based process creation. Never build a shell command from a game title, URI, metadata, or user-entered path.
- Apply timeouts and cancellation to external tools. Redact tokens and credentials from diagnostics.
- Treat missing sensors as unavailable, never as zero. Do not show invented performance or compatibility values.

Initial Windows integrations are Steam and locally installed titles, followed by Epic, GOG, and Amazon through supported Heroic-related tools where available. Ubisoft, EA, Battle.net, Riot, Xbox, and itch.io need separate capability reviews before implementation. Do not infer equivalent APIs or launch support between stores.

## Performance and session safety

Monitoring and optimization are separate. Monitoring reports the source, timestamp, and availability of each metric. Session changes capture the previous setting, write a versioned recovery record before applying changes, verify the result, and restore only changes GCC made.

Game Mode must never terminate critical Windows services or weaken anti-cheat, audio, network, or security protections. Any priority or power changes must be reversible and reported as applied, partially applied, or unavailable. Performance uplift is only reported from repeatable measurements with uncertainty.

## Existing scope that needs product alignment

Earlier work added Bazzite routing, peer voice rooms, and memory cleanup. The current master prompt sets Windows 11 as the first release and excludes custom voice and RAM-cleaner claims. This architecture keeps those existing features documented while placing them outside the new MVP path. Remove or redesign them only in a separately reviewed change that accounts for prior feature-preservation requirements.
