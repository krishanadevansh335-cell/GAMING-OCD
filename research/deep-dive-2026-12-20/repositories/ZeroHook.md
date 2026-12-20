# ZeroHook

- Source pin: `GS-ZeroHook/ZeroHook`, branch `main`, commit `47d2faf0e53d35505a69cd67fcb786a8409fe488`. `LICENSE` is GPL-3.0.
- Stack/evidence: README says core UI/logic is `ZeroHook.ps1`; `launcher/ZeroHookLauncher.cs` and `launcher/ZeroHookNative.cs` package a C# launcher/native helpers. Repo contains build scripts and GitHub release workflow.
- Observed features include read-only system diagnostics, backups and restore; also Defender exclusions, CFG changes, services/startup/task blocking, overlay DLL hooks and interrupt affinity. These features need admin and can weaken security or interfere with anti-cheat.
- Evidence: `ZeroHook.ps1` contains orchestration; `launcher/ZeroHookLauncher.cs` and `launcher/ZeroHookNative.cs` contain C# native helpers. The README explicitly describes CFG/Core Isolation, exclusions and live hooks in addition to diagnostic claims. This mixes reversible changes with security-sensitive and anti-cheat-adjacent controls.
- GCC use: only the concept of an explicit change inventory and clear restore state. Do not add exclusions, service disabling, CFG changes, hook blocking, undocumented injection, or kernel-adjacent tuning. GPL code is not copied.
- Performance claims in README are project claims, not reproduced GCC benchmarks. The repo does not provide a safe, portable optimization contract for GCC.


## Architecture sketch

```mermaid
flowchart LR
  UI[PowerShell UI] --> Script[ZeroHook.ps1 orchestration]
  Script --> Native[C# launcher and native helpers]
  Native --> OS[Windows policy, process and filesystem APIs]
  Script --> State[Config, logs and backups]
```

**Dependencies, tests, and limits:** PowerShell plus C#/.NET native helpers and Windows APIs. Repository build scripts exist; no code was executed. There is no GCC-relevant cross-platform path. Runtime overhead and restoration coverage were not measured. Security-related system changes make it unsuitable as a dependency.
