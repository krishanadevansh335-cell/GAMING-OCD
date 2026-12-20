# Engine implementation analysis

| Engine | Current GCC state | Research-derived decision |
|---|---|---|
| Application core | Tauri commands plus global launcher/cache mutexes | Move orchestration behind typed Rust services and managed app state; keep local-first, no microservices |
| Library | Steam/Epic/Heroic discovery; several IDs and launch URLs overloaded | One provider trait with enumerate, refresh, capabilities and typed launch actions; merge by provider identity plus optional user link |
| Launch | Single UI command in current workspace; protocol handoff can’t imply PID | Provider returns Started/HandedOff/Unsupported/Failed; process monitor attaches only when an executable/PID is verifiable |
| Database | SQLite schema now present; favorites still have local UI state | Migration registry, stable GCC ID, external identities, installation and user state; one transaction per scan |
| Compatibility | No sourced catalog | Unknown is a first-class state; source, checked time, exact game edition and platform must accompany claims |
| Performance | CPU/RAM partial, other metrics scaffolding | Read-only collectors first; separate metric provenance from reversible user-authorized profile controls |
| Recovery | Freezer and session journal exist; invasive auto changes disabled | Restore errors must be visible and journal retained. Add process creation identity before safe process actions |
| Linux | Minimal adapter | Capability registry (Steam/Flatpak/Gamescope/GameMode/audio/capture) and explicit Unsupported states |
| Communication | Peer room/WebRTC prototype | Keep optional; room access, relay/auth, TURN, signaling and moderation are separate production requirements |
| Recording | Web capture/file implementation partial | Add explicit runtime capability matrix; OBS integration through documented local WebSocket is the viable first integration |
| Giveaways | None | Catalog-only feed from permitted public sources; user follows official storefront URL to claim |
| Controller | No full controller navigation | Add after desktop flows are stable; reuse accessible focus model, do not copy console UI |

## Cross-source flow traces

1. GCC launch: UI click → `tauriBridge.launchGame` → Tauri `launch_game_by_id` → cached or rescanned `GameEntry` → registered store URI handoff or `LauncherService` → honest result. Current process tracking is unavailable for non-Steam protocol handoffs.
2. Heroic: supported frontend action → typed IPC → runner selected by store/game type → external store CLI/runtime → normalized status back to UI. GCC should observe installed Heroic metadata and use its registered URI; do not own store authentication.
3. Playnite: library plugin enumerates normalized `Game`; core stores provider ID and metadata; play action selects `GameAction`; returned `PlayController` tracks process tree and stop event.
4. Stoat: web client typed SDK → authenticated REST for durable operations, WebSocket gateway for events/presence; voice media handled by dedicated real-time service. It cannot be collapsed into an unauthenticated local room endpoint.

## Recording and streaming evidence

The current GCC implementation is a WebView media/capture prototype (`apps/desktop/src/services/mediaService.ts` and the Tauri recording/streaming commands in the working tree); this does not itself prove game capture, hardware encoding, source audio mixing or Bazzite portal support. OBS is the lower-risk first integration because it already owns capture/encoding and exposes the documented `obs-websocket` control API; GCC can stay a lightweight controller and avoid implementing graphics capture/encoder backends. Its Game Capture source is explicitly Windows-only; on Linux, window/desktop sources differ and PipeWire capture needs a compatible runtime/portal. Detect OBS and source availability instead of presenting one cross-platform capture claim. Keep WebSocket authentication enabled and restrict local endpoint access.

- OBS [Game Capture Source](https://obsproject.com/kb/game-capture-source): its source matrix marks Game Capture available on Windows and unavailable on Linux.
- OBS [Window Capture Sources](https://obsproject.com/kb/window-capture-sources): documents the Windows/Linux capture-source distinctions.
- Official [obs-websocket repository and protocol](https://github.com/obsproject/obs-websocket/blob/master/README.md#using-obs-websocket): built into OBS 28+ and recommends password protection; a runtime integration still needs version negotiation and authenticated local connection.

No OBS build or live capture was tested here. Recording quality, CPU/GPU overhead, audio sync, permission behavior, and encoder selection require Windows and Bazzite hardware tests.

See per-repository files for evidence and limits.
