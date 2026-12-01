# Recommended Roadmap & Implementation-Ready Tasks

## A. Executive Findings
1. **Highest-Value Repositories:** `PresentMon` (MIT — solves honest ETW frame-time measurement), `Playnite` (MIT — `PlayController` & unified library model), `HeroicGamesLauncher` (CLI runner pattern for Epic/GOG/Amazon via `legendary`/`gogdl`/`nile` without GPL taint), and `optimizerDuck` (risk-rated tweaks + mandatory pre-mutation recovery journal).
2. **Critical Corrections Confirmed:**
   - **EarTrumpet** has a custom "Excluded Entities" license clause — **reject code reuse**; use Win32 Core Audio COM APIs directly.
   - **GPL-2.0/3.0 tools** (`Atlas`, `optimizerDuck`, `Heroic`, `OBS`, `OpenRGB`) must never be copied into our MIT Rust/TS core; communicate only across clean CLI/WebSocket/TCP boundaries or study as architectural references.
   - **NVAPI > NVML** for consumer GeForce RTX laptop GPUs.

## B. Revised Project Structure
The existing monorepo structure (`apps/desktop`, `crates/gcc-*`, `platform/windows`, `platform/linux`) already aligns well with the research findings. Only one refinement is recommended for future milestones:
- Consolidate crash-recovery journals (`suspended_session.lock` + future power/NVAPI rollback state) under `crates/gcc-game-mode` (or a dedicated `recovery` module in `gcc-core`/`gcc-database`) rather than creating extra empty crates prematurely.

## C. Implementation-Ready Tasks (Windows-First Order)

### Task 1: Install Local Rust + MSVC Toolchain & Compile-Verify Milestone 1
- **Objective:** Compile-check the existing Milestone 1 Rust workspace and test a live Steam game launch (`Apex Legends` `1172470`) with Discord running.
- **Engine / Files:** Workspace `Cargo.toml`, `platform/windows/src/*`, `crates/gcc-library/src/lib.rs`, `crates/gcc-game-mode/src/lib.rs`.
- **Acceptance Criteria:** `cargo test --workspace` passes; launching a Steam game freezes non-whitelisted apps, keeps `discord.exe` and `steam.exe` responsive, and auto-resumes on exit.
- **Risks:** `cargo` and VS C++ Build Tools are not yet installed on this host.

### Task 2: Milestone 2A — Reversible Windows Power Plan & `SetPriorityClass`
- **Objective:** Switch Windows power plan to High/Ultimate Performance and elevate game PID to `HIGH_PRIORITY_CLASS` on launch, saving prior GUID to a recovery journal and reverting on exit.
- **Engine / Files:** `platform/windows/src/power.rs` (new), `crates/gcc-game-mode/src/lib.rs`.
- **External Reference:** `Atlas-OS/Atlas` (power plan concepts), `optimizerDuck` (backup/revert journal).
- **Acceptance Criteria:** Power plan changes during session and reverts on normal exit or crash recovery.
- **Tests:** Unit test recovery journal serialization/deserialization + integration test on Windows.
- **Risks:** Some Windows OEM/Modern Standby laptops hide Ultimate Performance GUID; fall back gracefully to High Performance or Power Mode slider.

### Task 3: Milestone 2B — NVAPI Session Power-State Integration
- **Objective:** Use NVAPI to request max performance state on the RTX 4070 Laptop GPU during gameplay and restore default on exit.
- **Engine / Files:** `platform/windows/src/nvapi.rs` (new), `crates/gcc-telemetry/src/lib.rs`.
- **Acceptance Criteria:** GPU P-state/power preference visibly updates during play and reverts after.
- **Tests:** Graceful no-op on non-NVIDIA GPUs.
- **Risks:** Driver/NVAPI version differences; never require admin.

### Task 4: Milestone 3 — PresentMon ETW Telemetry & Before/After Delta
- **Objective:** Integrate `PresentMon` (`MIT`) to capture FPS, 1% low, and frame-time percentiles before and after Game Mode.
- **Engine / Files:** `crates/gcc-telemetry/src/lib.rs`, `apps/desktop/src/pages/Performance/PerformancePage.tsx`.
- **External Reference:** `GameTechDev/PresentMon` (`MIT`), `CXWorld/CapFrameX` (`MIT`).
- **Acceptance Criteria:** One real captured session showing an honest measured delta in UI.
- **Tests:** Unit test CSV/stream parser and 1% low percentile calculation against fixture data.
- **Risks:** PresentMon ETW may require Performance Log Users group membership or scoped elevation.

### Task 5: Milestone 4 — SQLite Persistence (`gcc-database`) & Broken-Install Check
- **Objective:** Persist discovered games, playtime, custom `keep_running` preferences, and PresentMon history in SQLite; flag missing install directories.
- **Engine / Files:** `crates/gcc-database/src/lib.rs`, `apps/desktop/src/pages/Library/LibraryPage.tsx`.
- **External Reference:** `JosefNemec/Playnite` (`MIT`).
- **Acceptance Criteria:** Library survives restart, tracks playtime per session, and filters/flags uninstalled titles.
- **Tests:** In-memory SQLite round-trip tests.
- **Risks:** Schema migrations (keep simple versioned SQLite migrations in `data/migrations/`).
