# Playnite

- Source pin: `JosefNemec/Playnite`, branch `master`, commit `868b7cff3ec40f4c176308a332385a7caca425a9`. License file: `LICENSE.md` (MIT).
- Stack: C#/.NET, WPF desktop and fullscreen applications; plugin SDK. Exact project frameworks/dependencies require inspection of the pinned csproj/lock manifests before any port.
- Evidence: prior local report identifies `source/PlayniteSDK/Plugins` (`LibraryPlugin`, metadata/action interfaces), `source/PlayniteSDK/Models`, `source/Playnite/` and `source/Playnite.FullscreenApp`. The core pattern is provider-defined play actions and a PlayController which observes end-of-game rather than equating URI spawn with game start.
- GCC use: reimplement normalized model/provider/action/controller contract in Rust. MIT permits code reuse with notices, but no .NET/WPF import is recommended.
- Evidence: `source/Playnite/API/DatabaseAPI.cs` has `ImportGame`; `source/Playnite/Extensions/GameExtensions.cs` derives play actions; SDK contracts are under `source/PlayniteSDK/Plugins` and data records under `source/PlayniteSDK/Models`. Test harnesses are in `tests/` (PowerShell and extension integration tests). Repo is Windows/.NET oriented; it does not establish Linux behavior.
- Limits: detailed process-monitor implementation and external store plugins are separate from this core repository. No execution or benchmark was performed. See [index](../MASTER_REPOSITORY_INDEX.md).


## Architecture sketch

```mermaid
flowchart LR
  UI[Desktop or fullscreen UI] --> Core[Playnite core]
  Core --> SDK[SDK model and plugin contracts]
  SDK --> Provider[Library provider]
  Provider --> DB[Local game database]
  Core --> Action[Game action and PlayController]
  Action --> Proc[Observed game process]
```

**Dependencies, tests, and limits:** C#/.NET and WPF; extension APIs are the key dependency surface. `tests/` includes extension and setup automation. CPU/RAM overhead was not measured. This study does not map every bundled extension or current maintenance/release cadence; use the pinned source and release policy before selecting an interoperability contract.
