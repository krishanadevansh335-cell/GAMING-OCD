# Research Evidence Log

## Stage A — Local `GAMING-OCD` Repository Audit
- **Tracked Files:** 62 files inspected via `git ls-files`.
- **Structural Knowledge Graph (`/graphify`):** Executed `graphify` AST pipeline over `GAMING-OCD` (`graphify-out/graph.json`, `graphify-out/GRAPH_REPORT.md`):
  - **385 nodes, 593 edges, 25 communities, 0 import cycles.**
  - **Top God Nodes:** `ProcessFreezer` (18 edges), `GameEntry` (14 edges), `GameModeController` (14 edges), `useGameStore` (11 edges), `PlatformId` (10 edges), `SuspendedSession` (10 edges), `gcc-core` (9 edges), `LauncherService` (9 edges).
- **Implemented vs Planned Distinction:**
  - *Implemented:* `platform/windows` (`config.rs`, `whitelist.rs`, `process_freezer.rs`), `crates/gcc-library` (Steam VDF/ACF scanner), `crates/gcc-game-mode` (handoff-aware PID watcher), `crates/gcc-launcher` (Steam URI + exe launch), `apps/desktop` React shell (`tsc && vite build` passes).
  - *Stubs / Planned:* `gcc-database`, `gcc-compatibility`, `gcc-routing`, `gcc-telemetry`, `platform/linux`.
- **Local Toolchain Reality Check:**
  - `node v24.14.0`, `pnpm 12.23.0`, `git 2.53.0`, `uv`, `python`, `Steam` (`D:\SteamLibrary\steamapps\appmanifest_1172470.acf` verified) are present.
  - `cargo`, `rustc`, Visual Studio C++ Build Tools, `rea` MCP/CLI, and `ghidra` are **not installed** on this host.

## External Repository Verification (20/20 Shallow-Cloned & Inspected)
All 20 repositories were verified via `git ls-remote` and shallow-cloned (`--depth 1`) into scratch storage outside `GAMING-OCD` for direct inspection of `LICENSE`, manifests, and source directories:
1. `Atlas-OS/Atlas` (`main` @ `a78dd0710cb927043967a0de9ed81b508bb177d7`)
2. `itsfatduck/optimizerDuck` (`master` @ `434c2a50a471fccd0fcf321361f19a736af935cf`)
3. `JosefNemec/Playnite` (`master` @ `4673c9e0cb8ab58c308e1d2c4a31efc222d35730`)
4. `Heroic-Games-Launcher/HeroicGamesLauncher` (`main` @ `f263b469a1200c4bee1401d0a8826f9736a806cc`)
5. `ublue-os/bazzite` (`main` @ `b42cdec64f91b8218ff710724099cce6245805e0`)
6. `bottlesdevs/Bottles` (`main` @ `f373047004561a5609e083a6f884fde8391d4cf6`)
7. `mumble-voip/mumble` (`master` @ `0d30a6da86c4b2ffd42db13bba62abbed0618ff6`)
8. `morluto/rea` (`main` @ `db9a0300208ff52cbb981a0213ff3b60fb1cd6c8`)
9. `reacher-z/Awesome-REA` (`main` @ `f68cbccb0ecf250d03b7a141e773b7c5eb7655a3`)
10. `NationalSecurityAgency/ghidra` (`master` @ `b2b967da6b491552087811de71071ac57004a685`)
11. `GameTechDev/PresentMon` (`main` @ `e580ac87f21ce7885df7bce46d5022ad789a2eac`)
12. `LibreHardwareMonitor/LibreHardwareMonitor` (`master` @ `9e2d677cefff5c614ecc38da88fbc447eb478e2a`)
13. `CXWorld/CapFrameX` (`master` @ `acd26132be82a8d2f3011f0a189df1011154097a`)
14. `ChrisTitusTech/winutil` (`main` @ `0006bba70dfb0c902b6c5a4658bdd0d8b7415714`)
15. `EarTrumpet-Windows-11/EarTrumpet` (`master` @ `d7a56de5bfb32e6cf5a70ea4328d5c7cfae62a96`)
16. `obsproject/obs-studio` (`master` @ `6b658101861d406e6e5c0e2d3c99fa094a0bfde4`)
17. `CalcProgrammer1/OpenRGB` (`master` @ `1ab8f473749adedc3c1d144fd6bc6db534ac6920`)
18. `flightlessmango/MangoHud` (`master` @ `14e38c67c212e556ef7af4203e840cce087db0db`)
19. `FeralInteractive/gamemode` (`master` @ `a74b8106a2236d1f2696aa44c93bc4c8ef13b42e`)
20. `ValveSoftware/Proton` (`proton_9.0` @ `e78e12322b45bb31e95420a98d41e9aa13c2c07f`)
