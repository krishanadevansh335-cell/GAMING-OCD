# GAMING-OCD Architecture and Research Results

## Scope and evidence boundary

This is the concise decision record for the architecture prompt. It synthesizes the existing source-level repository investigations under [`deep-dive-2026-12-20`](deep-dive-2026-12-20/) and the current GCC checkout after merge commit `076135a` (which includes upstream `origin/main` commit `2c6bdc4`). Source was inspected statically; source presence is not proof that a feature works on a particular Windows or Bazzite installation.

The external-repository branch names, full commit hashes, license observations, and inspected paths are recorded in the [master repository index](deep-dive-2026-12-20/MASTER_REPOSITORY_INDEX.md) and [source evidence record](deep-dive-2026-12-20/SOURCE_CODE_EVIDENCE.md). Those pins were not freshly fetched during this synthesis. The image named `GCC Gaming Control Center UI Collage.png` was not available in the workspace or this chat's exposed attachments, so visual comparison and design changes against that reference remain open.

## Executive assessment

GCC has a suitable local-first foundation in React/TypeScript, Tauri 2, Rust, Cargo, and pnpm. The strongest current implementation paths are Steam/Epic/Heroic metadata discovery, typed Rust launch outcomes, SQLite schema and scan synchronization, and Windows-specific capability code. Several pages and commands exist without complete operational backing. In particular, Linux capability coverage is thin; compatibility data is not sourced; GPU/temperature collection is scaffolding; recording/capture is a WebView prototype; OBS control is not implemented; voice-room signaling is not production-secure; and dual-boot switching is unsupported.

The current frontend now contains functional launcher, library, performance, audio, streaming, settings, and communication surfaces. Some browser-preview fallbacks and explanatory placeholders remain. The earlier forest/crimson desktop mockup files still exist alongside the newer active app, but the active `src/app/App.tsx` mounts the newer `Shell` and page tree. The reference collage was unavailable, so no claim is made that the current web UI matches it.

## Project audit findings

| Area | Evidence in GCC | Assessment |
|---|---|---|
| App and IPC | `apps/desktop/src/app/App.tsx`, `apps/desktop/src/services/tauriBridge.ts`, `apps/desktop/src-tauri/src/lib.rs` | React actions call Tauri commands through a bridge. Keep native failures visible; browser preview must be clearly identified. A few preview paths still return sample/default values. |
| Library | `crates/gcc-library/src/lib.rs`, `crates/gcc-library/src/stores.rs`, `apps/desktop/src-tauri/src/commands/games.rs` | Steam manifests and local Epic/Heroic metadata are discoverable. Provider boundaries exist, but schemas and local files may change; validate installation and provider errors. |
| Launch | `crates/gcc-launcher/src/lib.rs`, `commands/games.rs`, `src/services/tauriBridge.ts` | A canonical Rust launch service returns distinct process-start, client-handoff, and failure outcomes. A store URI handoff does not prove a game process started and must not fabricate a PID or play session. |
| Persistence | `crates/gcc-database/src/lib.rs`, `commands/games.rs` | SQLite migrations and scan upsert logic exist. Favorites and other user state still need end-to-end persistence guarantees; test repeat scans, migrations, and provider failures. |
| Game Mode | `crates/gcc-game-mode`, `platform/windows/src/process_freezer.rs` | Journaling and Windows process/power primitives exist. Do not enable invasive automatic suspension or power changes until process identity, crash recovery, rollback, and hardware testing pass. |
| Performance | `commands/performance.rs`, `apps/desktop/src/pages/Performance/LivePerformance.tsx`, `crates/gcc-telemetry/src/lib.rs` | CPU/RAM and power-profile paths are present. GPU, temperature, and reliable FPS/frametime collection are not established. Memory trimming is not evidence of a frame-rate gain. |
| Compatibility | `crates/gcc-compatibility`, `pages/Compatibility/CompatibilityPage.tsx` | No verified live compatibility provider is connected. Unknown is the correct state until a sourced, dated record for the exact game/platform is available. |
| Linux/Bazzite | `platform/linux/src/lib.rs`, Linux branches in `commands/games.rs` | Steam/Heroic detection has limited Linux paths; the platform adapter is sparse. Flatpak, portals, Gamescope, session mode, audio, capture, and permission availability need capability-specific implementation and Bazzite testing. |
| Communication | `services/roomClient.ts`, `commands/rooms.rs`, communication stores/commands | WebRTC and signaling prototypes exist. Current unauthenticated HTTP signaling and room identifiers are not sufficient for a public service. Add short-lived capabilities, transport protection, limits, cleanup, TURN, abuse controls, and a threat model first. |
| Recording/streaming | `stores/useRecordingStore.ts`, `services/mediaService.ts`, `commands/recording.rs`, `commands/streaming.rs` | WebView capture and chunk persistence are partial. OBS discovery/launch is not authenticated OBS WebSocket control and does not verify recording state. Native capture, encoding, synchronization, recovery, and overhead remain unverified. |
| Giveaways and controller | No production discovery provider or complete gamepad navigation path found | Keep as later work: official public listings/links only; controller support should be accessible, event-driven, and tested across layouts/controllers. |

The complete feature-by-feature assessment is in [`GCC_FEATURE_STATUS.md`](deep-dive-2026-12-20/GCC_FEATURE_STATUS.md); the independent architecture and flow trace is in [`ENGINE_IMPLEMENTATION_ANALYSIS.md`](deep-dive-2026-12-20/ENGINE_IMPLEMENTATION_ANALYSIS.md).

## Reference repository conclusions

| Repository | Pin from research record | Useful pattern | GCC decision |
|---|---|---|---|
| Playnite | `master` · `868b7cff3ec40f4c176308a332385a7caca425a9` | Plugin contracts, normalized game models, launch actions/controllers | Reimplement small Rust provider/action contracts; avoid importing the .NET/WPF application. |
| ZeroHook | `main` · `47d2faf0e53d35505a69cd67fcb786a8409fe488` | Explicit change inventory and restore concepts | Study only. Reject hooks, security weakening, and invasive tuning; GPL-3.0 code is not copied. |
| RyTuneX | `main` · `8461531c5a11e0a800bd462733f5529f2ca3ca1d` | Service/view-model and rollback concepts | Study only. Reject broad tweaks and unsupported memory-cleaner performance claims; AGPL-3.0-only. |
| Heroic | `main` · `4bdc9e8b70965ec25d7d82751ae40c76d5d155ed` | Typed IPC and store runner boundaries | Treat the installed client as a companion/provider and use supported metadata/launch handoff; do not copy GPL-3.0 code. |
| Free Games Claimer | `main` · `99c1f05302aeece21a628797cfdffb561ee38956` | Provider, schedule, persistence, notification structure | Public offer catalog and official links only. Reject account automation, CAPTCHA, and anti-bot evasion; AGPL-3.0-only. |
| GameHub | `master` · `9327885393f022fd1cccb219a19c0f87ae5e0f5a` | Linux storefront collection and metadata patterns | Architecture reference only; GPL-3.0. |
| Heronite | `main` · `113680b33877e6e4d50f33778220611127e2af34` | Rust-native provider/session decomposition and console navigation | Architecture reference only; GPL-3.0-only. |
| Irori | `main` · `4408074f062edbf41335ca8c70eff8d8546a260b` | Native provider, Flatpak, packaging, and capability-conscious design | Architecture reference only; GPL-3.0-or-later. |
| REA | `main` · `56aea0047f7be0c13ec16419cfd1a9aa697bcfaa` | Optional authorized artifact-analysis workflow | Not needed for this source study; source inspection was sufficient. MIT. |
| Stoat backend | `main` · `442669ac82d2e661c1c19611c4441575836be29b` | Separation of REST, gateway, persistence, file, and voice services | Reference for a separately operated service only; AGPL-3.0 with crate exceptions. Too operationally large as an in-process desktop dependency. |
| Stoat for-web | `main` · `de28fcdfeaaae77f07fbd40037be8e420480ad79` | Client state and RTC/media-service boundary | No UI or source copying; AGPL-3.0. |
| Stoat self-hosted | `main` · `0c740a74062b0d0a082e8977c2e3302ccb2b9251` | Deployment configuration and secret handling | Not an MVP dependency; AGPL-3.0 and service operations required. |
| Spacebar | `master` · `3a139156103f260ab5f6aae7d119217ffd0adaa6` | Distributed API/CDN/gateway/voice context | Requested URL is a meta/community project, not the server. Reject Discord-protocol compatibility as GCC's target; AGPL-3.0. |

Every repository pin has inspected paths and remaining questions in [`repositories/`](deep-dive-2026-12-20/repositories/). These are static source observations, not runtime or benchmark results.

## Recommended architecture

```text
React / TypeScript / Tailwind UI
  └─ narrow, typed Tauri IPC commands
      └─ app services and managed state
          ├─ gcc-core: IDs, capabilities, typed errors and outcomes
          ├─ gcc-library: provider registry and normalized records
          ├─ gcc-launcher: one dispatcher and verified process sessions
          ├─ gcc-database: migrations, provider identity and user state
          ├─ gcc-compatibility: sourced, dated records; Unknown by default
          ├─ gcc-telemetry: provenance-bearing read-only metric collectors
          ├─ gcc-config / gcc-game-mode: explicit reversible profile actions
          ├─ gcc-communication: opt-in room/account interfaces
          └─ platform/{windows,linux}: capability detection and OS adapters
```

Use local services for library, launch, persistence, and telemetry. Do not add microservices for desktop-local work. Give each storefront provider a stable ID and typed capabilities, discovery/refresh result, and launch action. Model `Started`, `HandedOff`, `Unsupported`, and `Failed` distinctly; persist playtime only when an observed process identity/session supports it. Provider failures should be recorded independently instead of aborting all scans. Use database transactions and migrations for scan updates while preserving user-owned favorites, collections, and preferences.

For communication, keep GCC's peer room as an opt-in prototype only after security work. For a public/reliable product, choose a separately deployed media/communication service with documented interfaces and scoped credentials; Stoat is the most complete reference in this set, but its AGPL obligations and API/gateway/database/file/voice operations are too heavy for the desktop process. Do not copy Discord's look or use private APIs.

For capture, prefer authenticated control of an installed OBS through its documented local WebSocket API before embedding a capture/encoder stack. Detect the available OBS source/runtime per OS and report unsupported capture paths honestly. For giveaways, maintain a bounded public catalog and notification provider that opens official storefront pages; never automate claims or login.

## Priority roadmap and exit criteria

| Priority | Work | Minimum evidence to advance |
|---|---|---|
| P0 — foundation and reliability | One launch path; honest result states; provider identity; DB migration/upsert correctness; Tauri capability/CSP review; crash-safe recovery | Tests prove no fabricated PID/session, stable IDs through repeat scans, provider isolation, and restoration after injected failures. |
| P1 — essential gaming | Reliable Steam/Epic/Heroic and manual discovery, metadata/cache provenance, favorites and sessions, exact-install validation | Windows and Bazzite fixtures plus hardware smoke tests; errors for missing clients/permissions; no leaked store credentials. |
| P2 — platform and performance | Bazzite capability registry; measured read-only CPU/GPU/FPS/frametime providers; individually reversible profiles | Runtime availability matrix, known units/source/time, rollback and fault-injection coverage; repeated comparable benchmarks before any improvement claim. |
| P3 — communication and media | Secure room identity/signaling/TURN/reconnect; recording finalization and permission UX; OBS interoperability | Threat-model checks and multi-network room tests; Windows/Bazzite capture, A/V sync, crash-recovery, and game frametime measurements. |
| P4 — optional advanced | Controller navigation, official giveaway catalog, save/emulator integrations | Accessibility and controller parity; provider attribution, expiry/time-zone and duplicate tests; explicit support matrix. |
| Reject | Security-service changes, undocumented injection/hooks, anti-cheat/DRM bypass, broad process suspension, memory trimming advertised as FPS improvement, claimant automation, Discord private APIs, unreviewed GPL/AGPL code copying | No implementation. |

Detailed milestones and acceptance gates are in [`IMPLEMENTATION_ROADMAP.md`](deep-dive-2026-12-20/IMPLEMENTATION_ROADMAP.md); verification and benchmark cases are in [`TESTING_AND_BENCHMARK_PLAN.md`](deep-dive-2026-12-20/TESTING_AND_BENCHMARK_PLAN.md).

## Licensing and security decisions

GCC is MIT. No external runtime dependency is approved by the research record. Keep direct GPL/AGPL projects as references or separate applications/services unless a release-specific legal and engineering review approves another boundary. A separately deployed AGPL service still has license and operational obligations. Before a release, inspect the complete resolved transitive graph and bundled assets, generate an SPDX or CycloneDX SBOM, and retain notices.

Reject Defender/security exclusions, disabling security controls/services, undocumented injection, anti-cheat interference, arbitrary downloaded executables, unverified dual-boot changes, and unsupported platform claims. Validate executable paths and launch arguments; invoke without shell interpolation. Keep failed rollback journals and make errors visible. Treat room auth, relay, TURN, rate limits, reporting/blocking, capture consent, and file finalization as release gates.

## Verification in this work

- Inspected current repo source and the research records listed above.
- TypeScript check passed for the merged frontend.
- Vite production build passed for the merged frontend.
- No Rust build, Windows/Bazzite runtime check, hardware benchmark, or external-repository execution was performed in this pass.
- The image-reference UI comparison remains blocked because the named collage is not available to this chat or the local workspace.

## Detailed records

- [Repository pins and navigation](deep-dive-2026-12-20/MASTER_REPOSITORY_INDEX.md)
- [GCC source architecture](deep-dive-2026-12-20/REPOSITORY_ARCHITECTURE_ANALYSIS.md)
- [Source-grounded engine traces](deep-dive-2026-12-20/ENGINE_IMPLEMENTATION_ANALYSIS.md)
- [Feature status](deep-dive-2026-12-20/GCC_FEATURE_STATUS.md)
- [Source evidence](deep-dive-2026-12-20/SOURCE_CODE_EVIDENCE.md)
- [Feature comparison and priorities](deep-dive-2026-12-20/FEATURE_COMPARISON_MATRIX.md)
- [Windows](deep-dive-2026-12-20/WINDOWS_PLATFORM_ANALYSIS.md) / [Bazzite](deep-dive-2026-12-20/BAZZITE_PLATFORM_ANALYSIS.md)
- [Library design](deep-dive-2026-12-20/GAME_LIBRARY_ENGINE_DESIGN.md) / [launch design](deep-dive-2026-12-20/GAME_LAUNCH_ENGINE_DESIGN.md)
- [Performance](deep-dive-2026-12-20/PERFORMANCE_ENGINE_DESIGN.md) / [communication](deep-dive-2026-12-20/COMMUNICATION_ENGINE_DESIGN.md)
- [REA](deep-dive-2026-12-20/REA_INVESTIGATION.md) / [dependencies](deep-dive-2026-12-20/DEPENDENCY_AUDIT.md) / [licenses](deep-dive-2026-12-20/LICENSE_COMPATIBILITY.md)
- [Security review](deep-dive-2026-12-20/SECURITY_AND_SAFETY_REVIEW.md) / [integration decisions](deep-dive-2026-12-20/INTEGRATION_DECISIONS.md) / [unified architecture](deep-dive-2026-12-20/UNIFIED_SYSTEM_ARCHITECTURE.md)
