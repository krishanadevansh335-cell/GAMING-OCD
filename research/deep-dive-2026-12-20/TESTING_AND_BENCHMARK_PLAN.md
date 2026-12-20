# Testing and benchmark plan

## CI
- pnpm install frozen + TypeScript/Vite build.
- cargo fmt, clippy, test for workspace on Windows and Linux; separate Bazzite/Flatpak smoke job where feasible.
- Tauri bundle smoke build per OS, artifact signing later.
- License/SBOM and dependency audit; fail on unreviewed copyleft dependency.
- Static checks for command construction, unsupported fallback values and CSP/permission drift.

## Unit/integration
- Provider fixture tests for missing roots, malformed manifests, duplicate IDs and independent provider failures.
- SQLite migration/upsert tests proving stable GCC IDs and preferences survive rescan/uninstall.
- Launch dispatcher tests for Started/HandedOff/Unsupported/Failed; ensure handoff never fabricates PID/session.
- Recovery fault injection at each write/apply/restore boundary, PID reuse and stale journal cases.
- Compatibility Unknown/provenance/expiry and metadata source attribution.
- Media permission denial, recording stop/finalize/crash recovery and file-size limits.
- OBS interoperability: installed/not-installed, websocket v5 auth, OBS offline, permission denial, capture source mismatch (Windows Game Capture vs Linux PipeWire/window source), recording finalization and audio/video sync.
- Room token expiry, invalid invites, rate limiting, disconnect/reconnect and unauthorized participants.

## Performance benchmark
Compare baseline vs selected reversible profile over repeated identical game scenes and power/thermal conditions. Record OS build, driver, game version, resolution, graphics settings, run order, CPU/GPU clocks/temps, frametime percentiles, median FPS and confidence interval. Use PresentMon/ETW on Windows and supported MangoHud/FrameView equivalent on Linux. Do not publish improvement unless repeatability and uncertainty justify it. No synthetic “RAM cleaned = FPS gain.”
