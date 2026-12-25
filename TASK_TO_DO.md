# GAMING-OCD / GCC — Task To Do

**Current stage:** Working prototype with a substantial gaming foundation.  
**Last updated:** 2026-12-22

---

## Feature Status

| Feature | Status |
| --- | --- |
| Desktop dashboard | 🟢 Implemented |
| Steam discovery and launching | 🟢 Implemented |
| Epic discovery and launching | 🟡 Implemented, live launch issue unresolved |
| Heroic/GOG integration | 🟡 Implemented, live testing needed |
| SQLite library and favourites | 🟢 Implemented |
| Game session tracking | 🟡 Implemented, store detection has limitations |
| Game Mode | 🟡 Partial |
| CPU/RAM monitoring | 🟢 Implemented |
| GPU/FPS monitoring | 🟡 Partial |
| Memory cleanup | 🟡 Implemented, performance benefits unverified |
| Audio controls | 🟡 Partial |
| Discord-style voice | 🟡 Partial, separate backend work |
| Built-in recording | 🟡 Basic implementation |
| OBS integration | 🟡 Partial |
| Screen sharing | 🔴 Full integration pending |
| Online accounts | 🟢 Source implemented |
| Communities and messaging | 🟡 Source implemented, runtime verification needed |
| Invites and friends | 🟡 Partial |
| Bazzite support | 🟡 Code exists, live testing pending |
| Windows installer | 🟢 Previously built successfully |

---

## GitHub Status

| Branch | State |
| --- | --- |
| `main` | Stable, last verified CI green |
| `codex/communication-engine` | PR #2, Windows/Linux CI green |
| `backend` | Separate voice and LiveKit work |
| `NEEL` | Separate dashboard and UI work |

- The redundant `fix/verify-store-launch-handoff` branch was deleted.
- Two local launcher files remain uncommitted on `codex/communication-engine` (`apps/desktop/src-tauri/src/commands/games.rs` and `apps/desktop/src/pages/Library/LibraryPage.tsx`).

---

## Tasks To Do (Recommended Order)

- [ ] **1. Merge PR #2 (`codex/communication-engine` → `main`) after review**
  - Review the diff, including the two uncommitted local launcher files (`games.rs` error 1223 message and `LibraryPage.tsx` filtering/sections) and decide whether to include them.
  - Enable branch protection on `main` (require status checks before merging).
- [ ] **2. Integrate friend's `backend` voice & LiveKit changes**
  - Review `origin/backend` selectively — do **not** blindly merge it (it diverges heavily from `main`).
  - Port the LiveKit voice and room-presence functionality cleanly into the current architecture.
- [ ] **3. Finish Epic & Heroic/GOG live launch verification**
  - Reproduce and fix the Epic live launch issue.
  - Install/test Heroic & GOG on a real machine and verify detection and launching end to end.
  - Resolve real game titles for owned-but-uninstalled games (avoid raw `Steam App <id>` placeholders).
- [ ] **4. Complete voice rooms, screen sharing, OBS, and recording**
  - Finish Discord-style voice rooms and audio controls.
  - Implement full screen sharing integration.
  - Verify OBS integration (including NVENC recording test) and built-in recording end to end.
  - Runtime-verify communities, messaging, invites, and friends with a live PostgreSQL/communication server.
- [ ] **5. Complete Game Mode & honest performance monitoring**
  - Finish GPU/FPS telemetry (e.g., PresentMon) and verify any performance/memory-cleanup benefits with repeated benchmark runs.
  - Tighten store-launched game session tracking.
- [ ] **6. Validate Windows installer and Bazzite/Linux separately**
  - Re-verify Windows MSI/NSIS installer builds and clean install/uninstall.
  - Live-test Bazzite/Linux support on real hardware.

---

## Notes

GCC has a solid foundation. The biggest unfinished area is the complete communication and streaming experience. Green CI confirms compilation and automated tests, but live multiplayer, launcher handoffs, and capture testing still need manual verification.
