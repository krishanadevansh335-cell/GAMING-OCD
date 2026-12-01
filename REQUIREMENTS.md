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

- On `start_game_session`: switch the active Windows power plan to **High Performance / Ultimate Performance** (`PowerSetActiveScheme`), and set the game process priority to `HIGH_PRIORITY_CLASS` via `SetPriorityClass`.
- On session end (same resume path as the process-suspend logic): **revert** the power plan to whatever it was before — record the prior scheme GUID at session start, not a hardcoded "Balanced" assumption.
- GPU: use **NVAPI** (not NVML — NVML is for datacenter/Tesla cards and doesn't apply to this laptop GPU) to request the dGPU's max-performance state for the session, and revert on exit. Treat this as best-effort: if NVAPI isn't available/fails, log it and continue — this must never block a game launch.
- Keep a "revert journal" (similar in spirit to `suspended_session.lock`) so a crash mid-session can still restore the original power plan/GPU state on next recovery, the same way process suspension already recovers.

**Do not claim a specific fps uplift anywhere in UI or docs.** This feature's job is to apply the profile and let Milestone 3 measure the real effect — see below.

### 3.2 Milestone 3 — Honest telemetry (currently stub structs only in `crates/gcc-telemetry`)

- Integrate **Intel PresentMon** (ETW-based frame capture, open source) to record fps/frame-time, including 1% lows, for a play session.
- Capture one baseline (Game Mode off) and one with Game Mode on, same game, comparable scene/duration, and show the real delta in the UI — not a promised or assumed number.
- Pull CPU/GPU/temp via PDH counters / NVAPI sensors for the telemetry strip already stubbed in the dashboard UI.
- This feature exists specifically so any performance claim shown to the user is measured, not marketing — do not skip this in favor of just shipping the power/GPU automation without a way to verify it did anything.

### 3.3 OBS integration (not yet implemented)

- On-demand only: OBS does not auto-launch with a game; it launches when the user asks, and should offer "quit when game exits" the same way Discord does.
- When OBS is running, its process must land in `keep_running`/whitelist automatically for that session (same mechanism already used for the game exe and its siblings) — do not require the user to hand-edit `config.json` for this.
- Validate NVENC encoding actually works with the installed driver/OBS build before assuming it (don't just check that OBS launches — confirm a test recording succeeds).
- Recordings save to a non-system drive/shared data location, not `C:\` system folders — mirrors the same requirement already written for the eventual Linux/Bazzite side.
- Consider OBS's WebSocket plugin (already standard in modern OBS) for actually starting/stopping recording from the GCC UI, rather than just process-launching the OBS window — `Sidebar.tsx` already has a stub "streaming" tab referencing this; implement it instead of falling through to `LibraryPage`.

### 3.4 Discord Rich Presence (not voice chat — see non-goals)

- Integrate Discord's official Rich Presence SDK so a launched game shows as "Playing \<title\>" on the user's real Discord account.
- This is the entire scope of "Discord integration" for this project. Do not build any custom voice/chat transport — see Section 5.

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

## 7. Definition of done for this pass

- Workspace compiles clean on the actual Windows dev machine (Section 0). *(Done)*
- Playnite-startup-resume fix applied (Section 1).
- Milestone 2 (power/GPU) and Milestone 3 (real telemetry) both implemented and showing honest, measured before/after numbers for at least one real game session.
- OBS launches on-demand, lands in the whitelist automatically, and a real NVENC recording has been confirmed to work (not just assumed).
- Discord Rich Presence shows the correct game on a real Discord account.
- At least Steam + one additional storefront (via legendary/gogdl/nile) show up in the library scan.
- `gcc-compatibility`/`gcc-routing` read real catalog data instead of `CompatibilityPage.tsx` showing placeholder badges.
- `gcc-database` persists playtime/last-played/broken-install instead of returning an empty stub.
