# Milestone A verification report

**Status:** Core engine acceptance passed on Windows. The app executable builds; the optional MSI bundle step is blocked because the WiX download timed out.

## Implemented

- SQLite is the source of truth when the library opens. Provider scans run only for first initialization or when the user requests a rescan.
- Successful provider scans reconcile installation state and upsert provider-scoped identities. Favorite and launch settings survive refreshes. Games are not merged by title.
- Favorite migration keeps IDs that cannot yet be mapped and retries them after a later successful scan.
- Steam, Epic, Heroic-managed Epic and GOG, and manual import use the shared provider model. Provider errors remain visible without discarding successful results from other providers.
- Launch events distinguish requested, client handoff, verified direct process running, exited, and failed. A URI handoff never creates a PID or running session.
- Direct process sessions persist PID, lifecycle, exit code, and elapsed playtime. Session tracking failures are surfaced as warnings.
- CI workflows run Rust formatting/check/tests and frontend tests/build on Windows and Linux using frozen pnpm installs.

## Main files

- `crates/gcc-core/src/lib.rs` — stable identities, provider reports, launch and session lifecycle types.
- `crates/gcc-database/src/lib.rs` — schema migration v3, incremental synchronization, favorites, scan state, and session history.
- `crates/gcc-library/src/lib.rs` and `crates/gcc-library/src/stores.rs` — shared provider contract and Steam/Epic/Heroic/manual discovery.
- `crates/gcc-launcher/src/lib.rs` — validated direct launch and typed store handoff outcomes.
- `apps/desktop/src-tauri/src/commands/games.rs` and `apps/desktop/src-tauri/src/lib.rs` — database, refresh, launch lifecycle, and session IPC commands.
- `apps/desktop/src/services/tauriBridge.ts`, `apps/desktop/src/stores/useGameStore.ts`, `apps/desktop/src/types/game.ts`, `apps/desktop/src/app/App.tsx`, and the Home/Library pages — typed frontend integration and visible outcomes.
- `apps/desktop/test/` — frontend, lifecycle, favorite migration, and IPC command-contract tests.
- `apps/desktop/package.json`, `pnpm-lock.yaml`, and `.github/workflows/build-{linux,windows}.yml` — aligned Tauri versions, frozen dependencies, and CI checks.

## Verification

| Check | Result |
| --- | --- |
| `cargo fmt --all -- --check` | Passed |
| `cargo check --workspace` | Passed on Windows |
| `cargo test --workspace` | Passed: 31 tests |
| `pnpm install --frozen-lockfile` | Passed |
| `pnpm --filter desktop test` | Passed: 14 tests |
| `pnpm --filter desktop build` | Passed, including TypeScript compilation |
| `pnpm --filter desktop tauri build --no-bundle` | Passed; produced `target/release/gaming-ocd-desktop.exe` |
| `pnpm --filter desktop tauri build` | Rust release executable built; MSI bundling failed when the WiX download from GitHub timed out |

## Platform scope and remaining limits

- The workspace and Windows Tauri executable were compiled and tested on Windows. This is not a live Steam/Epic/Heroic game launch test.
- Steam URI launches, Epic launches, and Heroic launches report client handoff only. GCC does not claim that the game process started or record store-launched playtime.
- Direct process and playtime tracking applies when GCC starts the executable itself. If GCC exits unexpectedly while a game is running, the last persisted session can remain marked running.
- Epic manifest discovery is Windows-specific. Heroic-managed Epic/GOG discovery and manual executable discovery are implemented for supported Windows/Linux environments.
- Bazzite runtime behavior has not been tested; this report does not claim Bazzite support.
- The MSI installer artifact remains unverified because WiX could not be downloaded. The Windows executable itself built successfully.
