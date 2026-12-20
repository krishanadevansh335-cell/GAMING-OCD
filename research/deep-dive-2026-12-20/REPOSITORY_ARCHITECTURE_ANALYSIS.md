# Repository architecture analysis

## Method and scope

The local source was inspected first at base commit `4c292ef77d409d87c355eeb442357189afee05d0` (branch `main`), with current uncommitted files inspected separately. All 13 external repositories were then shallow-cloned separately from GCC, checked at the branch and full commit hashes in [the index](MASTER_REPOSITORY_INDEX.md), and inspected statically. No external script, binary, package, service, or app was run.

## Existing GCC architecture

```text
React/TypeScript
  └─ Tauri 2 invoke commands
      ├─ gcc-core: GameEntry, platform/target IDs, errors
      ├─ gcc-library: Steam, Epic manifest, Heroic config discovery
      ├─ gcc-launcher: Steam URI / executable launch
      ├─ gcc-database: SQLite schema and scan upserts (current workspace)
      ├─ gcc-game-mode: journal, session watcher and Windows changes
      ├─ gcc-config: configuration and power profiles
      ├─ gcc-telemetry: metrics types and partial collectors
      ├─ gcc-compatibility: records, no trusted provider integration
      ├─ gcc-routing: fallback only; no OS handoff
      └─ platform/{windows,linux}: OS adapters; Linux remains sparse
```

The separation is directionally good, but the library provider contract is currently scan-only and the canonical launch path does not yet model a provider-owned launch action/result. Store records still encode launch addresses in `executable_path`; this is an identity/type error. Tauri commands also act as orchestration and share global mutex state.

## Reference architecture patterns

- **Playnite:** SDK-defined library/metadata plugins and launch controllers; desktop and fullscreen clients share a core model. Strong pattern for GCC provider/action interfaces.
- **Heroic:** renderer/main/preload/common boundaries and typed IPC; store runner abstraction delegates Epic/GOG/Amazon operations to dedicated tools.
- **Heronite/Irori:** Rust native shells split into focused crates/modules, persistent local settings/library, controller-first UI and platform-specific provider implementations. GPUI itself is not a reason to replace GCC's Tauri stack.
- **RyTuneX/ZeroHook:** service/view-model separation and explicit option state. Their privileged tweak surface is not a model for GCC's safety boundary.
- **Stoat:** a distributed communication product with database, REST, gateway, file/proxy and daemon boundaries. This is a separate server product, not an in-process desktop feature.
- **Spacebar:** separates API, CDN, gateway and WebRTC but is AGPL and Discord-protocol compatible by design; not appropriate to embed or imitate.
- **Free Games Claimer:** scheduled browser/account automation is outside the allowed scope. Only provider catalog and notification ideas can transfer.

## Audit findings tied to GCC source

- `apps/desktop/src/services/tauriBridge.ts`: previous catch-all fallbacks could disguise native errors. Current workspace scopes demos to browser preview and propagates Tauri errors.
- `apps/desktop/src/pages/Compatibility/CompatibilityPage.tsx`: synthetic Platinum/EAC claims removed; current status is Unknown.
- `apps/desktop/src-tauri/src/commands/games.rs`: Home/Library now call one command; store URI handoff explicitly reports no process tracking.
- `crates/gcc-game-mode/src/lib.rs` and `platform/windows/src/process_freezer.rs`: automatic process suspension and automatic session power/priority changes are disabled; failed recovery keeps the journal.
- `apps/desktop/src-tauri/tauri.conf.json`: restrictive CSP added, including the local room relay origin. IPC capabilities and media-room threat model still need review.
- `crates/gcc-database/src/lib.rs`: new schema and scan upserts exist in the current workspace, but UI favorite writes, hidden state, collections and session/performance persistence are incomplete.
- `platform/linux/src/lib.rs` and `crates/gcc-routing/src/lib.rs`: Linux is not production integrated; OS routing returns unsupported.

## Unverified

No Rust/Tauri native build or runtime test was completed in this environment. Source presence is not proof of OS behavior.
