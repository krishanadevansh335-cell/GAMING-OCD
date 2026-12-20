# Recommended development roadmap

This sequence adopts the user's v0.2–v1.0 milestones and adds implementation gates from the source audit. A version is complete only when its acceptance evidence is met. UI presence, successful protocol handoff, or README claims do not count as proof of a working feature. The work below is a plan; no feature implementation or CI changes are made in this research pass.

## v0.2 — Foundation and stability

**Scope**

- Remove misleading mock results from desktop mode. Browser preview data must be visibly separate from Tauri results; native errors propagate to the UI.
- Unify Home and Library launch behavior behind one canonical Rust launch service and a typed result: `Started`, `HandedOff`, `Unsupported`, or `Failed`.
- Complete Game Mode safety work: process identity includes creation time, automatic suspension and unverified power/priority changes stay disabled, and failed restoration retains and surfaces the recovery journal.
- Add Rust and frontend test/build jobs to CI, plus Windows/Linux compile jobs and dependency/license checks.

**Exit gate**

- A launch handoff never reports a running game or playtime without an observed process/session.
- Simulated and native modes are clearly distinguished. Rust and frontend CI execute on clean checkouts; failures block release.
- Fault-injection covers apply/rollback failure, stale journal and PID reuse. Tauri permissions/CSP receive a documented review.

## v0.3 — Complete game library

**Scope**

- Implement stable provider identity and local SQLite migrations, then add providers incrementally: Steam, Epic/Heroic-installed metadata, and manual imports first; additional providers follow only through supported documented interfaces.
- Add artwork and metadata with provenance, bounded cache and attribution.
- Track playtime and recently played only from verified launch sessions.
- Keep user-owned favorites, collections and hidden state stable across scans and uninstall/reinstall.

**Exit gate**

- Provider fixture tests cover missing/malformed roots, duplicate external IDs, independent provider failure, scan repeatability and user-data preservation.
- Windows and Bazzite library fixtures confirm install discovery and show unsupported/unavailable states accurately.
- Store credentials remain in their original launchers. Heroic launch is reported as a handoff unless GCC can verify the game process.

## v0.4 — Performance center

**Scope**

- Add GPU utilization and temperature only through a supported collector for the detected hardware/runtime.
- Add FPS and frametime through a documented capture source (for example, a PresentMon integration on supported Windows setups or a supported Linux overlay/export path). No single source is assumed to work on every device.
- Add reliable per-game profiles only for explicit, reversible settings with snapshot, verification, crash recovery and rollback.
- Add background resource monitoring with a user-controlled sampling interval and measured overhead.

**Exit gate**

- Every metric carries unit, source, sample time and availability; missing values are not replaced with plausible numbers.
- A documented benchmark compares baseline and profile across repeated equivalent runs, including frametime percentiles, temperature, power state and uncertainty. Claims of improvement require evidence.
- Profiles are opt-in and do not change security controls, services, anti-cheat behavior or unrelated processes. Memory trimming alone is not presented as an FPS improvement.

## v0.5 — Bazzite integration

**Scope**

- Implement the dedicated Linux platform adapter around capability discovery, Steam library metadata, Flatpak application discovery, desktop portals, audio and capture capabilities.
- Validate Steam Gaming Mode/session behavior and Gamescope/Game Mode integration where available; report absent or restricted capabilities explicitly.
- Integrate real Proton compatibility information only from a maintained, attributable source keyed to exact game/platform/version. Unknown remains a valid state.
- Investigate a safe dual-boot handoff as a separate feature. Do not modify boot settings during research or by default.

**Exit gate**

- Test Bazzite KDE and GNOME variants, desktop and Steam Gaming Mode, installed Flatpak and non-Flatpak cases, and permission-denied paths on actual supported hardware.
- Each Linux capability is reported as available, unavailable, permission denied or unsupported with source and check time.
- Dual-boot handoff is excluded from v0.5 release unless design review covers bootloader/OS-specific behavior, secure configuration, explicit user confirmation, recovery, and repeated physical-machine tests for every supported boot configuration. Keep it disabled elsewhere.

## v0.6 — Fullscreen gaming experience

**Scope**

- Add controller navigation, a handheld-friendly layout and a fullscreen game library.
- Use Big Picture as a functional reference for controller usability only; create original GCC visuals, navigation and interaction design.
- Avoid coupling controller mode to game process suspension or other performance tweaks.

**Exit gate**

- Keyboard and controller can complete the same core tasks, including launch, navigation, dialogs, error recovery and settings.
- Test supported controller families, focus restoration, disconnect/reconnect and high-DPI handheld layouts. Input polling and UI overhead are measured.

## v0.7 — Media and communication

**Scope**

- Make recording reliable: capture permissions, game/window/display source, mixed audio, hardware encoding where available, configurable quality, safe output paths and recoverable finalization.
- Improve screen sharing with runtime-specific capture capabilities and visible consent.
- Integrate OBS through its documented authenticated local WebSocket API as the first capture/streaming route; keep capture and encoding in OBS rather than embedding a large new media engine by default.
- Secure voice rooms with short-lived join credentials, TLS or an equally protected transport, TURN support, participant controls, abuse limits, privacy indicators and reconnection handling.

**Exit gate**

- Recording is tested on Windows and Bazzite for audio/video sync, game frametime, encoding quality, output size, interruption recovery and permission denial.
- OBS integration handles missing OBS, unsupported capture source, authentication failure and disconnect without claiming success.
- Room threat model, authentication, invitation expiry, rate limiting, participant removal/report/block and multi-network TURN tests pass before public use. The current unauthenticated HTTP signaling prototype is not production-ready.

## v1.0 — Stable public release

**Scope**

- Signed installers and a verified update channel for each supported platform.
- Crash reporting with privacy controls, diagnostic export and recovery paths.
- Windows 11 and Bazzite compatibility testing across the documented hardware/runtime matrix.
- Release SBOM, license notices, support policy and reproducible build/release procedures.

**Exit gate**

- Clean-install, upgrade, rollback and uninstall checks pass for each supported package type.
- No unresolved critical crash, data-loss, launch-security or recovery defects; release artifacts are signed and their provenance verified.
- Only platform capabilities that passed the corresponding hardware tests are advertised as supported.

## Rejected or deferred

- DRM, anti-cheat, CAPTCHA, account-authentication or anti-bot bypass.
- Defender/security exclusions, security-service disabling, undocumented injection, broad process suspension, or system-wide tweaks without individually validated benefits and rollback.
- Automatic giveaway claiming. GCC may list public offers and link to official storefront pages.
- Copying GPL/AGPL code or assets into the MIT project without a reviewed licensing decision.
- Discord private APIs or copied proprietary interfaces.
- Dual-boot modifications without the separate design and physical-machine validation gate above.

## Cross-version dependencies

P0 stability and safe recovery precede profile controls. Provider identity and persistence precede dependable playtime and metadata. Platform capability discovery precedes Bazzite feature claims. Capture and room security precede public media features. Signing and update infrastructure precede the stable public release. The [feature integration matrix](INTEGRATION_DECISIONS.md#feature-integration-matrix) provides per-feature references, modules, platform targets, complexity, license/security constraints, acceptance evidence and overhead targets.
