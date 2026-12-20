# RyTuneX

- Source pin: `rayenghanmi/RyTuneX`, branch `main`, commit `8461531c5a11e0a800bd462733f5529f2ca3ca1d`. `LICENSE.md` is AGPL-3.0; `RyTuneX.csproj` targets WinUI 3 / Windows App SDK / .NET 10 Windows with self-contained MSIX packaging.
- Stack evidence: repository README describes WinUI 3, Windows App SDK, C# 14, .NET 10 Native AOT; folders include Services, ViewModels, Contracts and Models. `RyTuneX.csproj` is the pinned manifest target for dependency/MSRV review.
- Evidence: contracts under `Contracts/Services/`, implementations under `Services/`, UI pages under `Views/`; `Services/ItemRollbackService.cs` and `Services/IntelligentOptimizationEngine.cs` model per-item restore and recommendation/scoring. `App.xaml.cs` and `MainWindow.xaml.cs` call `MemoryHelper.TrimWorkingSet`, which is a host-process working-set operation and does not establish game FPS or system-wide memory reclamation.
- Architecture use: separate service contracts/view-models and item-specific rollback are references. Broad policy, startup/service/process/security and “clean memory” functionality is not suitable to port as GCC tuning without individually validated semantics.
- GCC decision: no source reuse/dependency; no memory-cleaner FPS claims and no security disabling. Validate any profile through before/after benchmarks and keep settings user-visible and reversible.


## Architecture sketch

```mermaid
flowchart LR
  View[WinUI pages] --> VM[View models]
  VM --> Contract[Service contracts]
  Contract --> Service[Optimization and settings services]
  Service --> OS[Windows APIs and settings]
  Service --> Rollback[Per-item rollback service]
```

**Dependencies, tests, and limits:** WinUI 3, Windows App SDK and .NET 10 Windows target; service contracts and rollback are useful structural patterns. The project is Windows-only. The presence of diagnostics or a reversible setting does not prove a gaming performance benefit. Tests and runtime overhead were not executed or benchmarked in this study.
