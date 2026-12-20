# Reference repository index

Study record: 2026-12-20. GCC baseline: `main` at `4c292ef77d409d87c355eeb442357189afee05d0`; the workspace also contains pre-existing uncommitted changes, which were preserved. External repositories were shallow-cloned into a separate reference-checkout directory outside the production tree. No external executable, script, package install, or service was run.

## Immutable source pins

| Repository | Requested URL | Branch | Full commit | License observed at pinned source | Architectural use / decision |
|---|---|---:|---|---|---|
| [Playnite](https://github.com/JosefNemec/Playnite) | `JosefNemec/Playnite` | `master` | `868b7cff3ec40f4c176308a332385a7caca425a9` | MIT | 2026-12-12 | Library plugin contracts, normalized records and process-aware sessions; reimplement contracts, no runtime dependency |
| [ZeroHook](https://github.com/GS-ZeroHook/ZeroHook) | `GS-ZeroHook/ZeroHook` | `main` | `47d2faf0e53d35505a69cd67fcb786a8409fe488` | GPL-3.0 | 2026-12-20 | Study explicit change inventory/restore ideas; reject security weakening, process hooks and invasive tuning |
| [RyTuneX](https://github.com/rayenghanmi/RyTuneX) | `rayenghanmi/RyTuneX` | `main` | `8461531c5a11e0a800bd462733f5529f2ca3ca1d` | AGPL-3.0 | 2026-12-16 | Service/view-model and reversible item concepts only; reject broad tweak or memory-cleaner claims |
| [Heroic](https://github.com/Heroic-Games-Launcher/HeroicGamesLauncher) | `Heroic-Games-Launcher/HeroicGamesLauncher` | `main` | `4bdc9e8b70965ec25d7d82751ae40c76d5d155ed` | GPL-3.0 | 2026-12-19 | Store runner boundaries and typed IPC pattern; delegate to installed supported clients, no code copy |
| [Free Games Claimer](https://github.com/vogler/free-games-claimer) | `vogler/free-games-claimer` | `main` | `99c1f05302aeece21a628797cfdffb561ee38956` | AGPL-3.0-only | 2025-05-16 | Provider/scheduling/notification concepts only; GCC offers public listings and official links, no claiming automation |
| [GameHub](https://github.com/tkashkin/GameHub) | `tkashkin/GameHub` | `master` | `9327885393f022fd1cccb219a19c0f87ae5e0f5a` | GPL-3.0 | 2022-05-25 | Linux store collection, filesystem and metadata patterns; architecture reference only |
| [Heronite](https://github.com/RafaelGoulartB/Heronite) | `RafaelGoulartB/Heronite` | `main` | `113680b33877e6e4d50f33778220611127e2af34` | GPL-3.0-only | 2026-12-19 | Rust provider/session and console navigation concepts; architecture reference only |
| [Irori](https://github.com/irori-app/irori) | `irori-app/irori` | `main` | `4408074f062edbf41335ca8c70eff8d8546a260b` | GPL-3.0-or-later | 2026-12-20 | Native provider/import and capability-conscious packaging concepts; architecture reference only |
| [REA](https://github.com/morluto/rea) | `morluto/rea` | `main` | `56aea0047f7be0c13ec16419cfd1a9aa697bcfaa` | MIT | 2026-12-19 | Optional authorized artifact analysis tool; not installed or run because source answered the research questions |
| [Stoat backend](https://github.com/stoatchat/stoatchat) | `stoatchat/stoatchat` | `main` | `442669ac82d2e661c1c19611c4441575836be29b` | AGPL-3.0 with crate-level exceptions | 2026-12-18 | Service topology and realtime/permission patterns; do not embed, optional independent service only |
| [Stoat for-web](https://github.com/stoatchat/for-web) | `stoatchat/for-web` | `main` | `de28fcdfeaaae77f07fbd40037be8e420480ad79` | AGPL-3.0 | 2026-12-19 | Client/LiveKit boundaries; no interface or source copying |
| [Stoat self-hosted](https://github.com/stoatchat/self-hosted) | `stoatchat/self-hosted` | `main` | `0c740a74062b0d0a082e8977c2e3302ccb2b9251` | AGPL-3.0 | 2026-12-03 | Deployment dependencies and secret/config operations; not a desktop-local MVP dependency |
| [Spacebar](https://github.com/spacebarchat/spacebarchat) | `spacebarchat/spacebarchat` | `master` | `3a139156103f260ab5f6aae7d119217ffd0adaa6` | AGPL-3.0 | 2026-10-16 | Meta/community project, not the server implementation; reject Discord protocol compatibility as GCC's target |

## Study coverage and limits

The 13 repository notes under [repositories/](repositories/) record source pins, stack, important files, workflows, dependencies, licensing, relevance, and unresolved questions. The source checkouts live under the Codex scratch `reference-checkouts` directory, not in GCC. Evidence is code and manifests at the full hashes above; project README performance/support claims are treated as claims until independently measured. Dependency license conclusions are provisional at direct-project level; a release SBOM and transitive license scan are required before shipping any dependency.

Spacebar is deliberately distinguished from `spacebarchat/server`: the requested URL resolves to the `spacebarchat/spacebarchat` meta/community repository. The server is a separate repository and was not substituted for the requested source pin.

## Navigation

Synthesis documents: [architecture analysis](REPOSITORY_ARCHITECTURE_ANALYSIS.md), [engine analysis](ENGINE_IMPLEMENTATION_ANALYSIS.md), [GCC feature status](GCC_FEATURE_STATUS.md), [source evidence](SOURCE_CODE_EVIDENCE.md), [feature matrix](FEATURE_COMPARISON_MATRIX.md), [Windows](WINDOWS_PLATFORM_ANALYSIS.md), [Bazzite](BAZZITE_PLATFORM_ANALYSIS.md), [library design](GAME_LIBRARY_ENGINE_DESIGN.md), [launch design](GAME_LAUNCH_ENGINE_DESIGN.md), [performance](PERFORMANCE_ENGINE_DESIGN.md), [communication](COMMUNICATION_ENGINE_DESIGN.md), [REA](REA_INVESTIGATION.md), [dependencies](DEPENDENCY_AUDIT.md), [licenses](LICENSE_COMPATIBILITY.md), [security](SECURITY_AND_SAFETY_REVIEW.md), [decisions](INTEGRATION_DECISIONS.md), [unified architecture](UNIFIED_SYSTEM_ARCHITECTURE.md), [roadmap](IMPLEMENTATION_ROADMAP.md), and [validation plan](TESTING_AND_BENCHMARK_PLAN.md).
