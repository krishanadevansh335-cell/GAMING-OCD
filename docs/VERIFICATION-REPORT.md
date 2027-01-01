# ONYX verification report

## Release assessment

**Development build passes automated checks. A fully verified release is not established.** The checks below cover the current Windows workspace. Hardware, external services and interactive workflows require separate acceptance tests.

## Automated checks

| Check | Result |
| --- | --- |
| `pnpm --filter desktop test` | Passed, 86 tests in 25 files |
| `pnpm --filter desktop build` | Passed, TypeScript and Vite production build |
| `cargo test --workspace` | Passed; ignored tests are excluded |
| OBS WebSocket v5 mock tests | Passed, 6 tests |
| Console navigation and device preferences | Passed, 8 tests |
| Replay path validation and recording chunks | Passed, 1 Rust and 3 frontend tests |
| Hardware sensor parsing and throttling evidence | Passed, 2 tests |
| FPS calculation and HUD configuration | Passed, 5 telemetry and 2 HUD tests |

## Critical release blockers

1. **Live frame capture** — PresentMon returned Windows access denied (exit 6). Verify ETW access with a running game and confirm the trace stops cleanly before advertising FPS capture as verified.
2. **Capture and replay reliability** — Verify real game capture, audio, playback, 30-second and five-minute saves, and hotkey conflicts. The replay buffer has a memory cap; five minutes is not guaranteed. FFmpeg must be on PATH.
3. **Online deployment and voice** — Verify PostgreSQL migrations and authenticated multi-client messaging, invitations, LiveKit microphone/camera/screen sharing, and reconnect in the deployed environment.
4. **Release signing** — Signed installer and updater publication require the configured signing keys and release credentials. Validate a clean Windows installation and update before release.

## Module gaps and live checks

| Module | Remaining work |
| --- | --- |
| Home | Visually verify responsive artwork and glass layout at multiple window sizes. |
| Library | Verify actual store launches and handoffs, particularly stores without an installation on this host. |
| Console | Quick-access menu and controller-operated performance controls are missing. Test physical Xbox/PlayStation controllers and Steam Deck. |
| Deck | Verify pairing, disconnect/reconnect and controls on a physical phone over the LAN. |
| Studio | OBS authentication, scenes and controls pass mock tests. Verify against live OBS. Mixer integration and streaming health analytics remain incomplete. |
| Replay | Custom shortcuts, a full editor and explicit hardware encoder selection remain missing. Audio mixing in replay needs work and live testing. |
| Pulse | NVIDIA readings were observed locally. Detailed AMD/Intel and CPU readings depend on available providers. Live ETW and in-game HUD testing remain open. |
| Boost | Verify reversible changes and crash recovery under real game load. |
| Social | Verify live Steam lobby joins, Discord RPC and LiveKit. Steam lobby IDs currently require manual entry. |
| Audio | Verify device switching, voice quality and actual per-application mixer behavior on hardware. |
| Devices / Display | Verify physical peripherals and monitor changes on supported hardware. |
| Remote | Dedicated remote play host and client remain unimplemented. |
| Core / Linux | Run on actual Bazzite hardware and verify platform-specific behavior. |

## Operational notes

- The frontend build reports a large JavaScript chunk warning.
- Windows-specific hardware and live service tests cannot be inferred from passing unit tests.
- The isolated PostgreSQL integration run did not complete. Its results remain unverified.
- Release credentials and local account secrets must stay outside Git.
