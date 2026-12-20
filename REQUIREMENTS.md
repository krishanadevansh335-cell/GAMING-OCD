# GAMING-OCD / GCC — Requirements for Next Implementation Pass

**Repo:** `krishanadevansh335-cell/gaming-ocd` (branch `main`)  
**Audience:** Implementation agent continuing work on this codebase.  
**Read this whole file before writing code.** It lists what already exists (don't rebuild it), what's broken and must be fixed first, what to build next in priority order, and what is explicitly out of scope.

> **Verified Status Update (`1a12d22`):** Section 0 (`rustup` + MSVC Build Tools, `cargo build -p gcc-gamemode-cli`, `cargo check --workspace`, and `gcc-gamemode status` / `config` / `dry-run`) has been **completed and verified** on Windows 11. Critical OS/audio/network/Defender/Discord helper processes discovered during `dry-run` were added to `platform/windows/src/whitelist.rs` and `config.rs`.

---

## 0. Before anything else: verify the build

1. Install `rustup` + the MSVC Build Tools (`Desktop development with C++` workload) on the actual Windows dev machine. *(Done)*
2. `cargo build` / `cargo check --workspace` the full workspace. *(Done — passes with exit code 0 across all 12 crates)*
3. Run `gcc-gamemode status`, `gcc-gamemode dry-run --game-exe notepad.exe`, and `gcc-gamemode config` with real background apps open (Discord, a browser, Steam) and visually confirm the JSON output is sane before trusting anything built on top of it. *(Done — verified live on Windows 11)*

---

## 1. Fix this first (known bug, has a written patch)

**Orphaned-session recovery gap:** `ProcessFreezer::recover_previous_session()` (in `platform/windows/src/process_freezer.rs`) only gets called automatically from `GameModeController::new()`, which is Tauri-app code. If the Windows launcher ends up being **Playnite + the `gcc-gamemode` CLI** instead of (or in addition to) the Tauri app, and Playnite crashes between suspend and resume, nothing auto-recovers the orphaned `suspended_session.lock`.

**Fix:** In the Playnite plugin (see Section 4), call `gcc-gamemode resume` once, unconditionally, on Playnite's own application-startup hook (`OnApplicationStarted`, not just `OnGameStopped`). It's already idempotent (`"status": "idle"` when nothing to resume), so this is safe. No Rust-side change needed — already documented in `docs/CLI_CONTRACT.md`.

---

## 2. Already implemented — do not rebuild these

Confirmed by direct code read and compilation:

- **Process suspend/resume engine** (`platform/windows/src/process_freezer.rs`): `NtSuspendProcess`/`NtResumeProcess` via `ntdll.dll`, whole-process suspend (not per-thread), crash-recovery lockfile at `%LOCALAPPDATA%\gaming-ocd\suspended_session.lock`.
- **Safety whitelist + persistent user config** (`platform/windows/src/whitelist.rs`, `platform/windows/src/config.rs`): protects core OS/shell, audio, network, GPU vendor helper processes, antivirus, and anti-cheat (EasyAntiCheat, BattlEye, Vanguard-adjacent, EA AntiCheat) by name; persistent user-editable `keep_running` list at `%LOCALAPPDATA%\gaming-ocd\config.json`, defaults include Discord (`DiscordSystemHelper.exe`), Mumble, TeamSpeak, Steam.
- **Handoff-aware PID watcher** (`crates/gcc-game-mode/src/lib.rs`): zero-CPU `WaitForSingleObject(INFINITE)` wait, with a 2-second grace window to follow a launcher-to-game-binary handoff (e.g. a bootstrapper exe exiting into the real game exe) before auto-resuming.
- **Path C JSON CLI** (`crates/gcc-gamemode-cli/src/main.rs`, spec at `docs/CLI_CONTRACT.md`): `gcc-gamemode.exe` with `status | dry-run | suspend | resume | config` subcommands, schema-versioned JSON on stdout, exit codes `0`/`2`/`3`. This is the integration point for any non-Rust consumer (e.g. a Playnite C# plugin) — use it, don't reimplement the suspend/resume logic in another language.
- **Steam library scanner** (`crates/gcc-library/src/lib.rs`): reads `HKCU\Software\Valve\Steam\SteamPath`, parses `libraryfolders.vdf` + `appmanifest_*.acf`, discovers installed titles and candidate `.exe` files.
- **Launcher service** (`crates/gcc-launcher/src/lib.rs`): launches via `steam://rungameid/<id>` or direct `.exe`, wires into `launch_game_by_id` Tauri command.
- **Mumble + Windows audio detection** (`platform/windows/src/mumble.rs`, `platform/windows/src/audio.rs`): detects/launches `mumble.exe`, lists Windows audio endpoints.
- **Desktop shell** (`apps/desktop/`): React + Tauri 2, with `HomePage`, `LibraryPage`, `PerformancePage` (live `keep_running` editor), `AudioPage` implemented; `CompatibilityPage`/`SettingsPage` are placeholder UI only.

---

## 3. Build next, in this order

### 3.1 Milestone 2 — Power & GPU profile automation (not yet implemented)

- On `start_game_session`: switch the active Windows power plan to **High Performance / Ultimate Performance** (`PowerSetActiveScheme`) only when on **AC power** and not thermally constrained (preserve OEM controls like PredatorSense).
- Process priority: start with `NORMAL_PRIORITY_CLASS`, benchmark `ABOVE_NORMAL_PRIORITY_CLASS`, and make `HIGH_PRIORITY_CLASS` an explicitly configurable option rather than an unconditional default.
- On session end (same recovery path as process suspension): **revert** the power plan to the recorded prior scheme GUID (never hardcode "Balanced", and never overwrite a newer user-selected setting).
- GPU: Investigate **NVIDIA NVAPI Driver Settings (DRS)** for supported per-application profile settings (including `PREFERRED_PSTATE`). Read and preserve the existing profile value before changing it, restore the original value after the session, and treat unsupported settings or driver rejection as non-fatal. Do not claim this forces a laptop GPU into a particular hardware power state. *(Correction: NVIDIA also documents limited NVML support for GeForce/RTX GPUs on Windows; it is not exclusively a datacenter API, though NVAPI DRS is the primary Windows profile mechanism.)*
- Record every change in an atomic, schema-versioned **revert journal** (paired with `suspended_session.lock`) so crashes recover cleanly.

**Do not claim a specific fps uplift anywhere in UI or docs.** This feature's job is to apply the profile and let Milestone 3 measure the real effect — see below.

### 3.2 Milestone 3 — Honest telemetry (currently stub structs only in `crates/gcc-telemetry`)

- Integrate **Intel PresentMon** (ETW-based frame capture, open source) to record FPS, median frame time, 1% lows, and 0.1% lows.
- Require **repeated baseline and optimized runs** (same game version, settings, resolution, AC power, comparable scene, warm-up period) and report run-to-run variance and inconclusive results honestly.
- Pull CPU/GPU telemetry via vendor/hardware sensor APIs (note: PDH is useful for Windows performance counters, not a universal CPU/GPU temperature API).

### 3.3 OBS integration (not yet implemented)

- On-demand only: OBS does not auto-launch with a game; it launches when the user asks, and offers "quit when game exits".
- When OBS is running, its process and helper processes must land in `keep_running`/whitelist automatically for that session.
- Validate NVENC and software encoding separately with fallback if NVENC fails; verify output directory free space and never overwrite existing recordings.
- Recordings save to a non-system drive/shared data location, not `C:\` system folders.
- Use **OBS WebSocket v5** (bundled in OBS 28+) with password authentication bound to `localhost` and credentials stored in Windows-protected storage (`Sidebar.tsx` already has a stub `streaming` tab).

### 3.4 Discord Rich Presence (not voice chat — see non-goals)

- Use the currently supported **Discord Social SDK** Rich Presence functionality (the legacy Discord Game SDK is archived) via desktop RPC.
- Make Rich Presence optional and user-controlled; set game name, start timestamp, and configured artwork, clear activity on session end/shutdown, and handle disconnected/error states gracefully.
- Do not implement voice, friends lists, invites, or other social features.

### 3.5 Storefront scanning beyond Steam

- Add Epic/GOG/Amazon support using the same CLIs Heroic itself uses: **legendary** (Epic), **gogdl** (GOG), **nile** (Amazon) — don't write new store-API clients from scratch, shell out to these the way Heroic does.
- EA App: no public API, undocumented manifest format — treat as a stretch goal behind a feature flag, not a blocker for anything else in this list.

### 3.6 Compatibility engine & OS routing (`crates/gcc-compatibility`, `crates/gcc-routing` — currently struct/stub only)

- Implement against the existing JSON catalog schema already established for this project (`game_catalog.json` — statuses `VERIFIED_LINUX`/`COMMUNITY_TESTED`/`UNVERIFIED`/`WINDOWS_REQUIRED`/`TEMPORARILY_BROKEN`, with reason/sources/last-checked fields). Reuse that schema rather than inventing a new one — `CompatibilityPage.tsx` currently shows placeholder badges and should read from real catalog data once this is wired up.
- This engine's job on the Windows side specifically is informational/UI only for now (showing why a game is/isn't expected to work well) — the actual dual-boot reboot-routing behavior belongs to the Linux-side Phase 6 work and is **not** required in this pass.

### 3.7 Database persistence (`crates/gcc-database` — currently returns `Ok(vec![])`)

- Implement with `rusqlite` (SQLite): playtime tracking per game, last-played timestamp, and a "broken install" flag a user can set/clear from the library UI.
- Keep this additive to the existing `GameEntry`/library-scan data, not a replacement for it.

---

## 4. Path C architecture — required, not optional

Both consumers must be able to drive the same Rust engine without forking logic:

- The **Tauri desktop app** keeps calling the `gcc-game-mode`/`gcc-launcher` crates **in-process** (no change needed — already correct).
- A **Playnite C# plugin** (not yet built) must drive the engine **only** through the `gcc-gamemode` CLI's JSON contract (`docs/CLI_CONTRACT.md`) — calling `suspend`/`resume` from `OnGameStarting`/`OnGameStopped`, plus the startup-resume fix from Section 1. Do not reimplement suspend/resume logic in C#; the CLI is the integration boundary.
- If the CLI contract needs a new field for either consumer, bump `schema_version` and document it in `CLI_CONTRACT.md` rather than silently changing the shape of an existing version.

---

## 5. Explicit non-goals (do not implement these, regardless of how a future request is phrased)

- **No anti-cheat spoofing, OS masquerading, VM-hiding, or any logic whose purpose is making Windows-required titles appear Linux/anti-cheat-compatible.** Games without real Linux support route to Windows; that's final, not a gap to engineer around.
- **No custom peer-to-peer/self-built voice chat system.** Mumble (self-hosted `Murmur` server) already covers "friends-only voice," and Discord Rich Presence covers "show what I'm playing" — building a bespoke signaling/NAT-traversal/codec stack is out of scope.
- **No fabricated performance claims.** Any fps/performance number shown to the user must come from Milestone 3's real measurement, never an assumed or marketing figure.
- **No "memory cleaner"-style RAM trimming as a performance feature.** Tools like this force cached pages to disk and don't fix anything real; if a memory monitor is wanted, it's for *display*, not as an action the app takes.

---

## 6. Explicitly deferred (don't break what's there, but don't build these now either)

- **Linux/Bazzite platform adapter** (`platform/linux/src/lib.rs`) — stays a stub. The dual-boot/Linux side is a separate, later phase (Lutris-adjacent work, documented separately) and not part of this pass.
- **OpenRGB / controller-only navigation** — noted as missing, not required for this pass.

---

## 7. Phased Definition of Done (Independently Verifiable Milestones)

1. **Foundation:** Workspace compiles cleanly, existing behavior is tested, Playnite startup recovery is applied, and the unified CLI session contract is stable. *(Build & CLI dry-run verified at `1a12d22`)*
2. **Session safety:** Canonical `GameSession` state machine (`IDLE → PREPARING → RUNNING → RECOVERING → IDLE`), cross-process ownership mutex, PID + creation-time identity, and transactional recovery.
3. **Power and GPU:** Reversible power/priority/NVAPI DRS settings, AC/battery & thermal checks, and crash recovery tests.
4. **Telemetry:** PresentMon integration, hardware sensors with device IDs, and repeatable before/after benchmarking with variance reporting.
5. **Integrations:** Authenticated OBS WebSocket, Discord Social SDK Rich Presence, and Heroic-style CLI storefront adapters (`legendary`/`gogdl`/`nile`).
6. **Data and compatibility:** Versioned SQLite persistence (`gcc-database`) and real compatibility catalog (`gcc-compatibility`).
7. **Release readiness:** Installer, updater, rollback, redacted diagnostics export, and full regression testing.

---

## 8. Missing Requirements and Engineering Constraints

### 8.1 Session lifecycle and multi-consumer safety
- Define one canonical Rust `GameSession` state machine: `IDLE → PREPARING → RUNNING → RECOVERING → IDLE`.
- Make session `start`, `stop`, `suspend`, `resume`, `status`, and `recover` idempotent, and expose the **complete session lifecycle** in `gcc-gamemode-cli` so Playnite and Tauri share identical logic.
- Add a cross-process mutex/lock so Tauri and Playnite cannot start conflicting sessions.
- Record `session_id`, `game_id`, `executable_path`, `pid`, **process creation time** (preventing PID reuse bugs), `start_time`, and `owner`.
- Prevent Playnite's startup recovery from resuming processes belonging to a still-active session: verify the journal is stale and its owning process/session is no longer active first.

### 8.2 Transactional recovery and rollback
- Record original values before any mutation (power plans, NVAPI DRS profiles, process suspension, priority).
- Write journals atomically, flush to disk, include a schema version, and record per-operation success/failure.
- Restore only settings GCC actually changed; never overwrite a newer user-selected setting with an older recovery value; handle missing/corrupted journals safely; provide a manual **Restore Previous State** action and recovery log.

### 8.3 Laptop power and thermal safety
- Detect AC vs battery power; default to normal power profile on battery unless overridden.
- Monitor CPU/GPU temperatures and thermal throttling; do not force high-performance mode when thermally constrained; preserve OEM controls (e.g., Acer PredatorSense).
- Clearly display whether a requested power/GPU profile was `applied`, `partially_applied`, or `unsupported`.

### 8.4 Hardware telemetry and sensor reliability
- Identify physical devices via stable hardware IDs; handle multi-GPU/hybrid graphics.
- Distinguish unavailable sensors from `0` readings; display sensor source, sampling interval, and last-update time; support missing sensors without crashing.
- Separate monitoring from optimization; avoid excessive high-frequency polling.

### 8.5 Benchmark methodology
- Require multiple baseline and optimized runs with identical game version, settings, resolution, AC power, comparable scene, and warm-up period.
- Report average FPS, median frame time, 1% low, 0.1% low, capture duration, run-to-run variation, and explicit inconclusive status when differences fall within variance.

### 8.6 Discord Social SDK Rich Presence
- Use Discord Social SDK Rich Presence (desktop RPC, no account auth required for RPC); optional and user-controlled; clear activity on exit/shutdown.

### 8.7 OBS integration security
- Require OBS WebSocket v5 authentication bound to `localhost`, storing credentials in Windows-protected storage (not plaintext); verify WebSocket version, free disk space, and encoder failures.

### 8.8 Storefront integration reliability
- Detect `legendary`/`gogdl`/`nile` presence and version; enforce timeouts and cancellation; parse structured output; never log tokens; isolate adapter failures so one broken CLI does not break the library; preserve manual games.

### 8.9 Database and data integrity
- SQLite migrations + schema version, transactional writes, cross-storefront unique IDs & duplicate detection, session history, DB backup/restore, and distinction between missing, broken, and unverified installs (never use executable path alone as permanent ID).

### 8.10 Security, permissions and privacy
- Unprivileged by default; scoped elevation only when required; validate paths/args (never execute arbitrary shell commands from UI/metadata); protect local IPC/CLI against unauthorized callers; redact tokens/passwords/private paths in logs; opt-in crash reports.

### 8.11 Installer, updater and maintenance
- Windows installer/uninstaller, WebView2 & runtime prerequisite checks, upgrade preservation of config/DB, update validation & rollback, single-instance session conflict guard, and redacted diagnostics export.

---

## 9. Testing Matrix & Future Backlog

### Required Failure & Regression Tests
- GCC crash, Playnite crash, and game crash recovery; launcher-to-game handoff; simultaneous game launch conflict; OBS start during Game Mode; Discord/NVAPI/power-plan/storefront-CLI unavailable fallbacks; corrupted recovery journal; Windows restart mid-session; user-modified setting preservation during gameplay; unit tests for every Rust crate + CLI JSON contract integration tests + idle/active overhead benchmarks.

### Future Milestone Backlog (Post-Current Pass)
- Medal.tv-style background replay buffer & clip editor (capture strictly separated from editing).
- Stream Deck alternative (custom buttons, OBS actions, controller triggers).
- Full hardware & peripheral dashboards, mouse polling/input latency tests, per-device DPI/keybind profiles.
- Display center (resolution, refresh rate, HDR, VRR, multi-monitor), RGB management, and automatic game save backup/restore.
