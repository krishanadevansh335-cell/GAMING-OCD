# GCC Roadmap

The Windows 11 desktop release is the primary acceptance target. Linux/Bazzite work stays in the codebase as a later platform milestone.

## Foundation and current work

- **Foundation — in place:** pnpm/Cargo workspace, React + TypeScript, Vite, Tauri 2, shared Rust crates, Windows adapter, and CI-oriented project structure.
- **Dashboard and library — partial:** dashboard and launcher UI, Steam scanning, Windows Epic manifests, Heroic-managed Epic/GOG scanning, search, store filters, favourites, rescanning, and registered-client launch handoff.
- **Launch/session safety — partial:** one desktop launch command now serves Home and Library. Steam and direct executable launch paths, store-client handoff, and a JSON CLI contract exist. Automatic process suspension, power-plan switching, and priority changes are disabled until recovery and process identity checks are hardened. Failed recovery steps retain the journal for retry.

## Windows MVP sequence

1. **Architecture and safety — document current boundaries, preserve existing behavior, and define the Windows release acceptance criteria.**
2. **Library persistence — partial:** versioned SQLite schema, store identity mapping, transactional scanner upserts, and favorite retention are implemented. Connect favorite edits and add hidden state, collections, playtime, last played, and broken-install flags. Keep scan results separate from user-owned data.
3. **Local library management — add and validate local executables, stable GCC IDs, duplicate handling, and clear install/launcher error states.**
4. **Universal launch — centralize protocol, CLI, and direct-executable strategies. Add timeout, cancellation, duplicate-launch handling, process tracking, and unsupported-launcher reporting.**
5. **Storefront adapters — improve Epic/GOG and add Amazon through supported tools. Assess Ubisoft, EA, Battle.net, Riot, Xbox, and itch.io one adapter at a time, based on available supported interfaces.**
6. **Session safety — complete the shared state machine, cross-process ownership, PID creation-time identity, atomic recovery journals, and startup recovery.**
7. **Performance — expose honest CPU/RAM and available GPU/sensor metrics, then add PresentMon-backed FPS/frame-time capture. Do not claim an optimization benefit without repeated measured runs.**
8. **Game Mode and profiles — add user-controlled reversible settings and per-game profiles, with safe restore behavior after crashes and launcher handoffs.**
9. **Social — add optional Discord Rich Presence and open the official Discord desktop app. Do not build custom voice or use user-token automation.**
10. **Release readiness — installer, prerequisites, migrations and backup, signed update flow, rollback, redacted diagnostics, and failure/recovery regression coverage.**

## Later platform work

- Linux/Bazzite discovery, launch adapters, sensors, and Game Mode are a separate milestone.
- Keep OS-specific operations in platform adapters so future Linux work does not require rewriting core models or library services.
- Compatibility information must include evidence and a last-checked date. A Windows-required result must never be presented as Linux-compatible.

## Existing features outside the current MVP path

The repository already contains Bazzite routing, voice rooms, recording, and memory cleanup. Preserve those features while working on the MVP. The current project prompt excludes custom voice development and memory-cleaner performance claims, so do not expand those areas as part of the roadmap above.
