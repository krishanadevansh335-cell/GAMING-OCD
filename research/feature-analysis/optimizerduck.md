# Repository Analysis: optimizerDuck (`itsfatduck/optimizerDuck`)

- **Canonical URL:** `https://github.com/itsfatduck/optimizerDuck`
- **Default Branch / Inspected Commit SHA:** `master` @ `434c2a50a471fccd0fcf321361f19a736af935cf`
- **License:** `GPL-3.0` ([LICENSE](https://github.com/itsfatduck/optimizerDuck/blob/434c2a50a471fccd0fcf321361f19a736af935cf/LICENSE), `THIRD-PARTY-NOTICES.md`)
- **Classification:** `E. ARCHITECTURE_REFERENCE`

---

## 1. What the Project Does
optimizerDuck (v2.29.0) is a Windows 10/11 WPF desktop optimization utility written in C# (.NET 10) offering categorized system tweaks, risk classification, automatic registry/state backups, startup management, and a hardware/feature dashboard.

## 2. Actual Architecture
Clean .NET 10 WPF MVVM architecture (`optimizerDuck.slnx`):
- **`optimizerDuck/Domain/`**: Core domain models for optimizations, risk ratings, and revert metadata.
- **`optimizerDuck/Services/`**: Execution engines (registry, WMI via `System.Management`, Scheduled Tasks via `TaskScheduler` v2.12.2, backup/restore services).
- **`optimizerDuck/UI/`**: WPF XAML views (`MainWindow.xaml`, `OptimizationPage.xaml`, `FeaturesPage.xaml`) bound via `CommunityToolkit.Mvvm`.
- **`optimizerDuck.Test/`**: Unit test project.

## 3. How Main Features Work Internally
- **Risk-Rated Tweak Model:** Each optimization declares metadata (category, risk level, description) and pairs an `Apply` path with a deterministic `Revert` / backup path.
- **Backup & Restore:** Records prior registry/service state before mutating Windows configuration, logged via `Serilog`.
- **Scheduled Task & Startup Inspection:** Uses `TaskScheduler` (`2.12.2`) and `System.Management` (WMI) to enumerate and toggle background tasks cleanly.

## 4. Important Source Directories & Files
- `optimizerDuck/optimizerDuck.csproj` — Build config (`net10.0-windows`, `UseWPF=true`, `TreatWarningsAsErrors=true`, `CETCompat=false` for Win10 compatibility).
- `optimizerDuck/Domain/` — Tweak definitions and risk models.
- `optimizerDuck/Services/` — Windows service, registry, scheduled task, and backup handlers.
- `optimizerDuck/UI/Pages/Optimize/Categories/OptimizationPage.xaml` — Categorized tweak UI.
- `THIRD-PARTY-NOTICES.md`, `PRIVACY.md`, `DISCLAIMER.md` — Governance and legal docs.

## 5. Main Dependencies
- `CommunityToolkit.Mvvm` (8.4.2), `Microsoft.Extensions.DependencyInjection` / `Hosting` (11.0.0), `Serilog` (4.4.0), `System.Management` (11.0.0), `TaskScheduler` (2.12.2).

## 6. Communication Mechanisms
- Direct in-process .NET Win32/WMI/Registry/COM calls; no external IPC daemon.

## 7. Security & Permission Requirements
- Requests elevation via `app.manifest` because registry/service/task mutations require Administrator privileges.
- **GCC Difference:** GCC must run unprivileged by default and isolate any future elevated tweak helper rather than running the entire UI elevated.

## 8. License Implications
- **GPL-3.0**: Cannot copy C# implementation or embed into MIT-licensed `GAMING-OCD` without relicensing under GPL-3.0. Study the **domain model** (risk ratings + mandatory backup/revert journal) and reimplement independently in Rust (`crates/gcc-game-mode`, `crates/gcc-recovery`).

## 9. Useful GCC Features
- **Risk Classification Badges** (`Safe`, `Moderate`, `Advanced`) on every optimization toggle.
- **Pre-Mutation State Snapshots** (Recovery Engine journal before changing any Windows power/service/registry setting).
- **Scheduled Task Visibility** without deleting tasks blindly.

## 10. Recommended Integration Assessment (`E. ARCHITECTURE_REFERENCE`)
- **Benefit:** High value for Recovery Engine and Decision Engine UX patterns.
- **Complexity:** Low (reference only).
- **Dependencies:** None (avoid .NET 10 runtime dependency in Tauri/Rust app).
- **License / Security Implications:** Safe as reference; enforces GCC's "every optimization records previous state" rule.
- **Maintenance Burden / Performance Overhead:** None.
- **Windows / Linux Compatibility:** Windows-specific reference.
- **Testing Requirements:** Unit-test state snapshot + rollback round-trips in `gcc-game-mode` / `gcc-database`.

## 11. What Should Not Be Copied
- .NET WPF stack, `app.manifest` always-admin elevation, or GPL-3.0 source code.

## 12. Known Limitations
- Windows-only; broad system tweaker rather than game-session-scoped launcher.

## 13. Evidence & Source References
- `https://github.com/itsfatduck/optimizerDuck` @ `434c2a50a471fccd0fcf321361f19a736af935cf` (`master`)
- Inspected files: `LICENSE`, `optimizerDuck/optimizerDuck.csproj`, `optimizerDuck/Domain/`, `optimizerDuck/Services/`
