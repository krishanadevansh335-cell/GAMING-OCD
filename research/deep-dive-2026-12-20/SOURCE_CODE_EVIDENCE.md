# Source-code evidence and provenance

## GCC baseline

- Inspected baseline: branch `main`, commit `4c292ef77d409d87c355eeb442357189afee05d0`.
- The workspace contains substantial pre-existing, uncommitted changes. They were kept intact and reviewed separately from the baseline.
- External source checkout directory is outside the GCC production tree. No external executable, script, installer, package, service, or analysis binary was run.

## External source pins and evidence

Each file link below is relative to the separately stored checkout at the named commit. The full hashes are also recorded in [MASTER_REPOSITORY_INDEX.md](MASTER_REPOSITORY_INDEX.md).

| Repo / pin | Evidence inspected |
|---|---|
| Playnite `master` `868b7cff3ec40f4c176308a332385a7caca425a9` | `source/Playnite/API/DatabaseAPI.cs` (`ImportGame`), `source/Playnite/Extensions/GameExtensions.cs`, `source/PlayniteSDK/Plugins`, `source/PlayniteSDK/Models`, and `tests/` |
| ZeroHook `main` `47d2faf0e53d35505a69cd67fcb786a8409fe488` | `ZeroHook.ps1`, `launcher/ZeroHookLauncher.cs`, `launcher/ZeroHookNative.cs`, `README.md`, `SECURITY.md`, `LICENSE` |
| RyTuneX `main` `8461531c5a11e0a800bd462733f5529f2ca3ca1d` | `RyTuneX.csproj`, `Services/ItemRollbackService.cs`, `Services/IntelligentOptimizationEngine.cs`, `App.xaml.cs`, `MainWindow.xaml.cs`, `LICENSE.md` |
| Heroic `main` `4bdc9e8b70965ec25d7d82751ae40c76d5d155ed` | `src/preload/ipc.ts`, `src/preload/api/library.ts`, `src/backend/`, `src/common/`, E2E specs, `package.json`, `COPYING` |
| Free Games Claimer `main` `99c1f05302aeece21a628797cfdffb561ee38956` | `epic-games.js`, `gog.js`, `prime-gaming.js`, `src/config.js`, `src/util.js`, `docker-compose.yml`, `package.json`, `LICENSE` |
| GameHub `master` `9327885393f022fd1cccb219a19c0f87ae5e0f5a` | `meson.build`, `INSTALL.md`, `src/app.vala`, `src/utils/`, source provider directories under `src/data/`, `COPYING` |
| Heronite `main` `113680b33877e6e4d50f33778220611127e2af34` | workspace `Cargo.toml`, `crates/xbox/src/{lib,details,files}.rs`, `SECURITY.md`, `LICENSE` |
| Irori `main` `4408074f062edbf41335ca8c70eff8d8546a260b` | workspace `Cargo.toml`, `crates/xbox/src/{api,auth,friends,model}.rs`, Flatpak manifest, packaging tests, fuzz target inventory, `LICENSE` |
| REA `main` `56aea0047f7be0c13ec16419cfd1a9aa697bcfaa` | `src/cli.ts`, `src/cliBuiltinArguments.ts`, `native/windows/src/`, `docs/`, `package.json`, `LICENSE`; source only, tool not executed |
| Stoat backend `main` `442669ac82d2e661c1c19611c4441575836be29b` | workspace `Cargo.toml`, `crates/bonfire/src/websocket.rs`, `crates/bonfire/src/events/impl.rs`, voice ingress daemon, root compose and README, `LICENSE` |
| Stoat for-web `main` `de28fcdfeaaae77f07fbd40037be8e420480ad79` | workspace/package manifests, `packages/client/components/rtc/state.tsx`, `VoiceProcessor.ts`, `vite.config.ts`, `Dockerfile`, `LICENSE` |
| Stoat self-hosted `main` `0c740a74062b0d0a082e8977c2e3302ccb2b9251` | `compose.yml`, `generate_config.sh`, `secrets.env.example`, `Caddyfile`, README, `LICENSE` |
| Spacebar `master` `3a139156103f260ab5f6aae7d119217ffd0adaa6` | requested repository root `README.md`, `SECURITY.md`, `instances/README.md`, `LICENSE`; this is a project/meta repo, not the separate server repository |

## Evidence quality and open limits

Source paths establish implementation shape, not runtime correctness or performance. Author README compatibility and benchmark statements remain attributed claims. External dependency transitives, full SBOMs, all platform runtime combinations, and measured CPU/memory overhead were not established in this static study. These remain acceptance work in the roadmap and validation plan. Findings about exact functions/classes are expanded in each [repository analysis](repositories/).

The baseline-to-working-tree feature comparison and source paths are recorded in [GCC_FEATURE_STATUS.md](GCC_FEATURE_STATUS.md). It explicitly distinguishes the empty database stub at the baseline commit from the newer, still-partial SQLite scan-sync implementation in the uncommitted workspace.
