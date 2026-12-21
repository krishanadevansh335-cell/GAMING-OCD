# GAMING-OCD Architecture and Repository Research

**Status:** Consolidated research note; reviewed against the local `NEEL` checkout and the existing `research/` documents.  
**Scope:** Architecture audit, source-evidence map, reference-project decisions, platform/security assessment, roadmap, and explicit research gaps.  
**Important:** This is not a claim that all requested external repositories were freshly cloned and fully inspected. Network DNS was unavailable to the local Git client during this pass. Existing pinned reports are cited where present; web evidence and unpinned findings are marked separately.

## 1. Executive assessment

GAMING-OCD already has a suitable foundation: a React/TypeScript and Tauri 2 desktop UI, a Rust workspace with domain crates, a SQLite database crate, several store scanners, a canonical Rust launcher service, Windows and Linux adapter crates, local recording, and an optional communication service. The next priority is to close the gap between declared modules and demonstrably working platform behavior, and to ensure every UI action reaches one documented service path.

Most useful patterns for GCC are:

1. A provider contract and normalized game identity, following the architectural shape documented in Playnite and Heroic, implemented within GCC's Rust `GameProvider` boundary.
2. One launch service which validates a game, launch target and arguments, then reports process tracking or external-client handoff as distinct outcomes.
3. Capability reporting that distinguishes supported, unavailable, permission-denied and not-yet-implemented behavior. The current Linux crate is only a predicate and is not a feature-complete platform adapter.
4. Read-only telemetry first; reversible configuration changes only after explicit authorization, snapshotting, recovery journaling and tested rollback.
5. Keep communication as an independently deployed optional service if it remains; do not bundle a Stoat server into a lightweight desktop client.

The main risks are uneven implementation depth across platform modules, stale documentation which describes different project snapshots, capability/UI overstatement, potential duplicated launch pathways, and third-party license confusion. In particular, public-source documentation is not a substitute for verifying a pinned source tree and its license files.

## 2. Audit of the current repository

### 2.1 Structure and stack

- `apps/desktop`: React, TypeScript, Vite, Tailwind and Tauri 2 UI.
- `apps/desktop/src-tauri`: Tauri command registration and adapters into Rust services.
- `crates/gcc-core`: shared domain types and errors.
- `crates/gcc-library`: provider abstraction and installed-game discovery; includes Steam scanning and store scanner modules.
- `crates/gcc-launcher`: launch validation, executable spawn and store URI handoff.
- `crates/gcc-database`: SQLite local persistence and schema migrations.
- `crates/gcc-config`: configuration model and persistence.
- `crates/gcc-game-mode`: lifecycle/recovery mechanisms; Windows process suspension paths require careful safety validation.
- `crates/gcc-telemetry`: currently a metrics data model, not a complete cross-platform collector.
- `crates/gcc-routing` and `crates/gcc-compatibility`: workspace modules whose effective behavior must be checked against implementation and registered Tauri commands; presence alone does not prove feature completion.
- `platform/windows`: registry, audio, power and process-related adapters.
- `platform/linux`: currently `is_linux_gaming_environment()` only; Bazzite-specific discovery, Gamescope, Flatpak and system integration are not evidenced by this file.
- `services/communication-server`: separate Rust service with migrations and account endpoints; deployment, threat model and operational security are separate from the desktop client's local-first behavior.

### 2.2 Evidence traced locally

| Flow | Evidence in this checkout | Assessment |
|---|---|---|
| Tauri command registration | `apps/desktop/src-tauri/src/lib.rs::run` registers game, performance, recording, room, audio, communication and routing commands | Concrete IPC surface; inspect each handler for real adapter calls and error mapping |
| Game discovery | `crates/gcc-library/src/lib.rs::GameProvider`, `SteamScanner::discover_installed`, provider modules | Real provider boundary and local filesystem scanning; store coverage differs by provider |
| Launching | `crates/gcc-launcher/src/lib.rs::LauncherService::launch` validates identity/install state/args, spawns executable or hands off URI | Canonical service exists; verify all UI and command paths invoke it, and process tracking handles launcher-child handoff |
| Persistence | `crates/gcc-database/src/lib.rs::LocalDatabase`, `CURRENT_SCHEMA_VERSION = 3`, SQLite transaction/migration code | Real local DB foundation; verify all relevant commands use it consistently and backups/migration failure are handled |
| Telemetry | `crates/gcc-telemetry/src/lib.rs::HardwareMetrics` | Data structure only in inspected file; not evidence of live CPU/GPU/temperature collection |
| Linux | `platform/linux/src/lib.rs::is_linux_gaming_environment` | Stub-level capability; do not advertise broad Bazzite support from this implementation |
| Web UI tests | `apps/desktop/test/*` includes game store, bridge, command contract, local profile and communication tests | Tests exist; their presence does not establish Rust workspace/platform integration coverage |
| Recording | Tauri `commands/recording.rs` plus frontend `useRecordingStore` and streaming page | UI implementation exists; verify actual capture API availability and quality/perf on Windows and Bazzite separately |

Local research already present: `research/MASTER_REPOSITORY_INDEX.md`, `research/RESEARCH_EVIDENCE.md`, `research/FEATURE_CATALOG.md`, `research/INTEGRATION_MATRIX.md`, `research/LICENSE_AUDIT.md`, `research/DEPENDENCY_ANALYSIS.md`, `research/SECURITY_AUDIT.md`, `research/RECOMMENDED_ROADMAP.md`, Windows/Linux plans, and per-repository reports. These documents contain point-in-time conclusions and must not be treated as current HEAD verification. Some of their inventory and recommendations refer to projects not present in the prompt's exact 13-repository set.

### 2.3 Gaps to resolve in code and docs

- Prove one path from UI launch through Tauri command to `LauncherService`; remove/redirect any independent launch implementations.
- Record per-provider scan errors without discarding successful providers; test duplicate normalization and install validation.
- Map supported OS capabilities at runtime. Do not populate telemetry or compatibility values with synthetic data.
- Fill Linux/Bazzite adapters incrementally and report unsupported features. Bazzite's immutable OS model makes host package installation assumptions unsafe.
- Audit command permissions and Tauri capabilities against each registered command. Validate all filesystem paths and process arguments at the backend boundary.
- Document the policy for process suspension, power settings and recovery. Keep broad suspension disabled unless safety gates, crash recovery and OS-specific integration tests pass.
- Add Rust unit/integration coverage for providers, launch outcomes, database migrations and platform adapters; add Windows and Bazzite CI or documented manual hardware test runs.
- Reconcile old and current research dates, commits, license evidence and repository lists.

## 3. Reference repository findings

### 3.1 Evidence and pinning rules

Existing local reports pin these relevant source snapshots: Playnite `master @ 4673c9e0cb8ab58c308e1d2c4a31efc222d35730`; Heroic `main @ f263b469a1200c4bee1401d0a8826f9736a806cc`; REA `main @ db9a0300208ff52cbb981a0213ff3b60fb1cd6c8`. Their detailed reports are linked below. The current local environment could not resolve `github.com` through `git ls-remote`, so I did not invent exact SHAs for ZeroHook, RyTuneX, GameHub, Heronite, Irori, Stoat, Stoat frontend, Stoat self-hosted or Spacebar. Those rows explicitly need a refreshed pinned checkout. Current web pages are mutable and are cited only for claims they directly support.

| Project | Evidence and architectural value | License / GCC decision |
|---|---|---|
| [Playnite](REPOSITORY_ANALYSIS/Playnite.md) | Existing pinned report traces SDK plugin contracts, normalized game model and launch controller. Strong library/session design reference. | MIT per existing pinned report. Reimplement compatible concepts in Rust; no need to import the .NET/WPF stack. |
| ZeroHook | Current README describes a Windows PowerShell tool with a C# launcher, administrator access for some operations, backups and update integrity checks. Its feature set includes invasive service/registry/security-adjacent changes. Use only for threat-model critique and reversible-change lessons; reject security weakening, injection and broad system changes. [Repository README](https://github.com/GS-ZeroHook/ZeroHook) | README identifies GPL-3.0. Research only; no source or binary integration into GCC. Exact branch/SHA not pinned here. |
| RyTuneX | Existing prompt target; this pass verified its README/wiki identifies AGPL-3.0. Research safe diagnostics and settings presentation only; do not import tweak scripts or make unsupported performance claims. | AGPL-3.0; research only unless a separately reviewed service boundary is justified. Exact source tree not pinned in this pass. |
| [Heroic](REPOSITORY_ANALYSIS/HeroicGamesLauncher.md) | Existing pinned source report describes store-manager adapters and external runners including Legendary, gogdl and Nile. Current upstream README confirms those provider roles. This suggests a provider boundary and external process integration, not copying Heroic internals. [README](https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher) | GPL-3.0-only per pinned report. Prefer optional, user-installed documented runner interfaces where license, authentication and platform support are individually verified. |
| Free Games Claimer | Prompt identifies scheduling/persistence/notification architecture as desired research areas, but no pinned source-tree evidence was available in this pass. Do not claim endpoint or automation behavior. Design only a user-consented public-offer feed using official links and expiration metadata; no account automation. | License must be checked at pinned commit before any reuse. Default decision: architecture reference only. |
| GameHub | Prior local docs do not contain a pinned project-specific analysis. Public installation page confirms Linux distribution packages, not internal architecture. Inspect app entry point, provider, DB and launch flow at a pinned commit before making implementation claims. [Install documentation](https://github.com/tkashkin/GameHub/blob/master/INSTALL.md) | Verify actual LICENSE and maintenance state at pinned commit; architecture reference only pending that check. |
| Heronite | Current public docs expose an extension permission model with explicit declared capabilities and sensitive access. This is a useful extension-security pattern; not evidence for the entire app architecture. [Extension documentation](https://github.com/RafaelGoulartB/Heronite/blob/main/docs/extension/extensions.md) | Public third-party listing reports GPL-3.0; verify LICENSE at pinned commit. No code reuse pending audit. |
| Irori | Current project README claims a Rust/GPUI native cross-platform launcher, broad provider coverage and keyring storage. Treat performance figures and feature counts as project claims until reproduced; inspect keyring, providers, launch and database source at pinned commit. [Repository](https://github.com/irori-app/irori) | README states GPL-3.0. Architecture reference only; no code/vendor integration into MIT GCC. |
| Stoat backend | Current README documents Rust backend services including API, file and daemon processes, MongoDB/Redis and development dependencies. More operationally complex than GCC's local desktop core. [Repository](https://github.com/stoatchat/stoatchat) | Review each repository license/brand policy at pinned revision. Evaluate as a separately operated service, not an embedded dependency. |
| Stoat web client (`for-web`) | Current README describes a Solid.js web frontend and local/official backend configuration. This client is not React and is a complete product UI, so it should not be embedded just to add GCC communication. [README](https://github.com/stoatchat/for-web) | Verify license and branding terms at pinned revision; independently deployed service boundary only. |
| Stoat self-hosted | Compose/config repository deploys backend, web, file and proxy services; requires secrets, domain, TLS and ongoing security updates. [README](https://github.com/stoatchat/self-hosted) | Deployment recipes do not make service code MIT-compatible. Operate only as an optional separate installation after security/ops review. |
| Spacebar | Public project describes a Discord-compatible reimplementation; server package reports AGPL-3.0-only. That product compatibility goal is not aligned with GCC's original communication UX. Evaluate only documented APIs if needed; no private Discord API use. [Server repo](https://github.com/spacebarchat/server) | AGPL-3.0-only indicated in server package; verify each component and current maintenance before considering. |
| REA | Existing pinned report describes an MCP/CLI orchestrator and source-backed analysis workflow, with optional bridges to external analysis tools. Useful as a research method, not runtime dependency. [Detailed report](REPOSITORY_ANALYSIS/rea.md) | MIT per pinned report; tool may be evaluated in an isolated research environment. Do not run unknown binaries/scripts or inspect protected targets. |

### 3.2 Evidence limitations and unresolved items

The full prompt asks for branch and full commit SHA, manifests, entry points, internal execution traces, data models, errors, resource overhead, security, licenses, maintenance and tests for all 13 repositories. This note does **not** claim those tasks are complete for eight projects without existing pinned reports. Before using any unpinned external finding for an implementation decision, create separate shallow research checkouts outside this repository, record `git rev-parse HEAD`, inspect actual license files and trace source. Do not clone to `research/` production source.

## 4. Proposed unified architecture

```mermaid
flowchart LR
  UI[React / TypeScript UI] --> IPC[Typed Tauri command boundary]
  IPC --> Core[gcc-core domain and capability model]
  Core --> Library[gcc-library provider registry]
  Core --> Launch[gcc-launcher canonical launch service]
  Core --> DB[gcc-database SQLite]
  Core --> Compat[gcc-compatibility]
  Core --> Telemetry[gcc-telemetry read-only collectors]
  Launch --> Platform[Platform adapter interfaces]
  Platform --> Win[Windows adapter]
  Platform --> Linux[Bazzite/Linux adapter]
  Core --> GameMode[gcc-game-mode and recovery journal]
  UI --> Media[Recording/audio UI through capability-gated services]
  UI -. optional network .-> Comm[Independently deployed communication API]
```

Keep desktop-local functions in-process; avoid microservices. Use typed async service interfaces. The command boundary validates input, maps errors to stable user-visible categories, and never treats UI validation as a security boundary.

### Engine boundaries

- **Application core:** IDs, capability/status types, typed errors, events and application lifecycle only. No OS implementation details.
- **Library:** `GameProvider` trait with provider ID, capabilities, discovery, refresh and installation validation. Normalize identity by provider plus external ID, preserve provenance and per-provider errors. Database owns GCC metadata; provider-specific metadata remains attributable.
- **Launch:** Only `LauncherService` accepts a `LaunchRequest`. Separate `SpawnedProcess`, `ClientHandoff`, `Unsupported`, `Failed` outcomes. Track process identity and child handoff without pretending the store launcher process is the game.
- **Compatibility:** Versioned sourced metadata records with `known`, `unknown`, `unsupported` and stale states. Do not infer compatibility from a successful install scan.
- **Telemetry:** Read-only adapters emit timestamped metric samples and collection status. No fabricated GPU temperatures or FPS. Unsupported vendor/OS APIs return unavailable.
- **Performance profiles:** Declarative, named, user-authorized operations with pre-change snapshot, atomic journal, rollback on failure/startup recovery, least privilege, dry-run explanation and audit record. No anti-cheat interaction, security exclusions, undocumented injection or broad process suspension.
- **Platform adapters:** Capability query + operation traits; Windows and Linux implementations independently declare support. Bazzite uses documented user-session/system interfaces and respects immutable host design.
- **Communication:** Keep GCC's current API/domain independent. If a mature external platform is selected, connect through supported documented API and deploy it separately. Do not import Stoat/Spacebar source into the MIT desktop.
- **Recording:** Frontend capture capabilities must be runtime-tested on supported Tauri/WebView runtimes. Prefer OS-supported capture and optional OBS interoperability through documented local API; report unavailable otherwise.
- **Giveaways:** Fetch public, permitted feeds on user request or opt-in schedule; show publisher, official storefront URL, expiry and last-checked time. Never automate sign-in/claiming or evade bot controls.
- **Controller navigation:** Add semantic focus order and gamepad abstraction only after UI route/content structure stabilizes; avoid an app-wide input hook.

## 5. Engine recommendations and feature matrix

| Priority | Feature | Evidence/reference | Proposed GCC module | Win 11 | Bazzite | Complexity | Acceptance evidence |
|---|---|---|---|---|---|---|---|
| P0 | One launch path and typed outcomes | Local `gcc-launcher::LauncherService`; Playnite controller pattern | `gcc-launcher`, Tauri game command | Yes, installed provider/handoff dependent | Yes, only validated executable/URI paths | Medium | Contract tests for invalid ID, missing install, args, spawn, handoff, tracking failure |
| P0 | Capability truth and IPC boundary audit | Local command registry vs Linux stub | `gcc-core`, `gcc-routing`, Tauri command layer | Yes | Yes | Medium | Every visible control maps to implemented / unsupported / permission state; command contract tests |
| P0 | Recovery-safe configuration | Existing game-mode journal; optimization references for reversible change | `gcc-config`, `gcc-game-mode` | Limited by adapter and privilege | Limited by documented interfaces | High | Crash/restart rollback integration tests on dedicated machines |
| P1 | Provider lifecycle + normalized IDs | Playnite, Heroic patterns; local `GameProvider` | `gcc-library`, DB schema | Steam/manual currently evidenced; verify Epic/GOG | Steam/Flatpak/provider dependent | Medium-high | Fixtures and duplicate/error isolation tests per provider |
| P1 | Session tracking and playtime | Local launcher outcomes and DB sessions | `gcc-launcher`, `gcc-database` | Yes for tracked process; URI handoff needs validation | Same | Medium | Process tree/launcher handoff tests, persisted history test |
| P2 | Linux capability and Bazzite adapters | Existing Linux adapter is stub; Bazzite project requires separate pinned audit | `platform/linux`, `gcc-routing` | N/A | Incremental | High | Bazzite device matrix; unsupported states verified; no host mutation |
| P2 | Real telemetry | Existing telemetry struct only; Windows APIs/PresentMon documented in earlier research | `gcc-telemetry`, platform adapters | Per metric/API | Per metric/API | High | Recorded hardware fixtures plus overhead benchmark, no fabricated values |
| P2 | Compatibility metadata | No data source proven in this audit | `gcc-compatibility` | Yes, source dependent | Yes, source dependent | Medium | Source timestamp/provenance and unknown-state tests |
| P3 | Recording and screen share | Existing Tauri recording commands and WebRTC room code | recording and communication services | Capture APIs vary | Capture APIs vary | High | Runtime capture matrix, CPU/GPU overhead and audio sync tests |
| P3 | Text/voice communications | Existing separate communication server; Stoat as optional service candidate | `gcc-communication`, `services/communication-server` | Yes | Yes | High | Authz tests, reconnect tests, deployment security review and load tests |
| P4 | Public free-game feed | Free Games Claimer pattern only; no account automation | New provider under `gcc-library` or `gcc-discovery` | Yes | Yes | Low-medium | Official-link validation, expiry and notification opt-in tests |
| P4 | Extension/plugin system | Playnite extension architecture / Heronite permission docs | Future `gcc-library` contract; no arbitrary code loader yet | Yes | Yes | High | Capability sandbox review and signed/consented extension lifecycle |
| Rejected | Defender/security-service changes, anti-cheat interference, hidden injection, automated account claiming | Safety boundary | None | No | No | N/A | Must remain absent |
| Rejected | Copying Heroic/Irori GPL, Stoat/Spacebar AGPL or other copyleft code into MIT core without legal review | License evidence above | None | No | No | N/A | SBOM/license review blocks merge |

## 6. Windows 11 and Bazzite capability posture

### Windows 11

Use documented Win32 APIs with least privilege. Keep normal library discovery and launching unprivileged. Separate privileged operations, if ever justified, into explicit consent-gated adapters with narrow scope. Registry lookups and filesystem paths are untrusted inputs. Do not globally change service startup, Defender, firewall, boot entries or anti-cheat-sensitive settings. Hardware telemetry should expose missing driver/API support rather than install a kernel helper silently.

### Bazzite Linux

Do not equate `cfg!(target_os = "linux")` with Bazzite support. Discover desktop/session, Steam/Flatpak locations and relevant services as capabilities. Prefer user-session D-Bus and documented interfaces, avoid immutable-host package mutations, and do not assume systemd-boot layout. GameMode, Gamescope, Proton and Flatpak availability are optional and version dependent. Dual boot should remain a separate, read-only research topic; no boot modification during development.

## 7. Communication backend recommendation

**Recommendation:** First harden and document GCC's current separately deployed Rust communication service and WebRTC room flow. Keep it optional and decoupled from the desktop's core. Compare a Stoat integration only if the desired feature set exceeds this service's scope and the team is prepared to operate a remote service, secrets, storage, TLS, abuse controls, moderation and security updates.

Stoat is more feature-complete but its backend, web frontend and deployment are separate repositories/services, increasing operations and resource costs. The frontend is Solid.js and the self-hosted stack includes multiple service dependencies. Spacebar aims at Discord-compatible behavior and the server is AGPL-3.0-only, so it offers weaker product fit and higher license/brand risk. Integrating either does not remove the need for GCC authorization, privacy and moderation design. Do not embed a full server in the desktop app.

## 8. Licensing and SBOM decisions

GCC's root license is MIT. Maintain a generated SBOM for shipped direct/transitive packages and native binaries, including version, source, SPDX expression, distribution mode and notices. Re-check licenses at exact pinned versions: a repository's top-level license does not necessarily cover bundled tools/assets. Existing local `research/LICENSE_AUDIT.md` remains the detailed prior audit, but source pins must be refreshed before distribution.

| Candidate | Decision | License action |
|---|---|---|
| Playnite | Architectural reference | MIT source report pinned; no code required |
| Heroic | Architecture reference or carefully isolated documented tool adapter | GPL source remains separate; audit runner license and distribution independently |
| ZeroHook / RyTuneX | Research only | GPL-3.0 / AGPL-3.0; reject reuse; safety review excludes invasive behaviors |
| Irori | Architecture reference | GPL-3.0; no code copying/linking in MIT app |
| Stoat / Spacebar | Optional independent deployment/API evaluation | Verify repo-specific licenses, service API and brand terms; AGPL component stays separate |
| Free Games Claimer, GameHub, Heronite | No integration decision until pinned license audit | Check exact LICENSE, dependencies, trademarks and maintenance |
| REA | Optional isolated developer tool | Existing report says MIT; include tool and transitive notices if redistributed (prefer not to ship) |

## 9. Security and reliability review

- Treat game metadata, executable paths, launch arguments, URIs, provider output and IPC payloads as untrusted.
- Use argument arrays (`Command::args`), never shell interpolation; retain length/control-character checks and add provider-specific URI allowlists.
- Redact credentials/tokens from tracing and crash reports; use OS credential stores for any account token.
- Tauri allowlists/capabilities should expose only required commands. A UI-hidden control is not access control.
- Use transactional SQLite updates and migration backups; test interrupted migrations and corruption handling.
- Bound subprocess output, timeouts, file sizes and network responses; make provider failure isolated.
- For online comms, require authz per room/channel action, rate limits, secure session storage, abuse/report/block paths, reconnect state reconciliation and explicit consent for capture.
- Keep optional research projects in a scratch checkout outside the GCC production tree. Inspect scripts before execution; do not run unknown artifacts.
- No DRM, anti-cheat, authentication or access-control bypass. Do not implement broad process freezing or security exclusions.

## 10. Prioritized implementation roadmap

### P0 — foundation and truthful behavior

1. Trace and enforce the canonical `LauncherService` for every launch surface.
2. Publish a capability/status contract shared by Rust and UI; remove “working” claims without backend evidence.
3. Audit every registered Tauri command against permissions, input validation, error mapping and tests.
4. Add provider and database contract tests, migration recovery tests, and Windows/Linux build CI.
5. Review Game Mode suspension safety gates and recovery; leave risky automation disabled unless all acceptance conditions are met.

### P1 — essential library/launch behavior

1. Provider registry with per-provider status/error isolation, normalized IDs and duplicate handling.
2. Validate store URI and executable launch types, process handoff tracking, install health, session persistence and playtime.
3. Add manual import and store adapters only through documented or license-reviewed interfaces.

### P2 — cross-platform capability and telemetry

1. Implement real Linux capability discovery and Bazzite test matrix; do not infer from OS name alone.
2. Add measured telemetry through supported OS APIs; start read-only and benchmark overhead.
3. Add sourced compatibility metadata and honest unknown states.

### P3 — communication and multimedia

1. Harden current GCC auth, room and WebRTC lifecycle; add moderation and reconnect behaviors.
2. Validate capture APIs and performance on both platforms; add optional OBS interoperability only through documented local API.
3. Re-evaluate Stoat after a concrete feature/operations comparison.

### P4 — optional functionality

1. Public giveaway discovery and opt-in expiry notifications.
2. Controller-first navigation and extension capabilities after core APIs stabilize.

### Testing and benchmark gates

- Unit: provider normalization, ID collision, launch validation, URI allowlist, compatibility provenance, config journal serialization, telemetry percentiles.
- Integration: SQLite migration/rollback, Tauri command contract, store handoff, room authz, recording lifecycle.
- Platform: Windows 11 standard user and elevated boundary tests; Bazzite KDE and GNOME/Steam session checks where supported.
- Performance: baseline idle CPU/RAM; scan time and memory versus library size; launch overhead; recording CPU/GPU and dropped frames; telemetry collection overhead. Publish hardware/software, sample size and raw methodology. Do not claim gains without measured results.
- Reliability: crash injection around config writes, process exit/handoff, interrupted recording, network reconnect and DB migration.

## 11. Source references

### Local source evidence

- [Tauri command registry](../apps/desktop/src-tauri/src/lib.rs)
- [Game provider implementation](../crates/gcc-library/src/lib.rs)
- [Canonical launcher service](../crates/gcc-launcher/src/lib.rs)
- [SQLite database implementation](../crates/gcc-database/src/lib.rs)
- [Telemetry model](../crates/gcc-telemetry/src/lib.rs)
- [Linux adapter](../platform/linux/src/lib.rs)
- [Playnite analysis](REPOSITORY_ANALYSIS/Playnite.md)
- [Heroic analysis](REPOSITORY_ANALYSIS/HeroicGamesLauncher.md)
- [REA analysis](REPOSITORY_ANALYSIS/rea.md)
- [Existing research evidence](RESEARCH_EVIDENCE.md)
- [Existing security audit](SECURITY_AUDIT.md)
- [Existing integration matrix](INTEGRATION_MATRIX.md)
- [Existing license audit](LICENSE_AUDIT.md)

### Public source references reviewed for this note

- [ZeroHook README](https://github.com/GS-ZeroHook/ZeroHook)
- [RyTuneX README](https://github.com/rayenghanmi/RyTuneX/blob/main/README.md)
- [Heroic README](https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher/blob/main/README.md)
- [GameHub install documentation](https://github.com/tkashkin/GameHub/blob/master/INSTALL.md)
- [Heronite extension model](https://github.com/RafaelGoulartB/Heronite/blob/main/docs/extension/extensions.md)
- [Irori repository](https://github.com/irori-app/irori)
- [Stoat backend](https://github.com/stoatchat/stoatchat)
- [Stoat web frontend](https://github.com/stoatchat/for-web)
- [Stoat self-hosted deployment](https://github.com/stoatchat/self-hosted)
- [Spacebar server](https://github.com/spacebarchat/server)

## 12. Completion checklist for the full prompt

- [x] Inspect local architecture and trace selected UI/IPC/backend flows to source.
- [x] Reuse existing pinned Playnite, Heroic and REA reports rather than duplicate them.
- [x] Record preliminary platform, architecture, safety, license and integration decisions.
- [x] Separate verified facts, upstream claims and unverified points.
- [ ] Fresh pinned checkout and complete source trace for ZeroHook, RyTuneX, Free Games Claimer, GameHub, Heronite, Irori, all three Stoat repositories and Spacebar.
- [ ] Verify branch/full SHA, source files, tests, maintenance, dependencies, resource use and license for each of those checkouts.
- [ ] Reconcile the older research inventory with the exact repository list in the pasted prompt.
- [ ] Obtain review before major implementation, per the pasted prompt.
