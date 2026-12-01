# Dependency Analysis (Windows-First Minimum Viable Stack)

Guided by `/ponytail` ("the smallest change that fully solves the task; never add a dependency for a few lines") and the baseline `GAMING-OCD` stack:

## 1. Already Installed & Verified
- **Frontend:** `react` 18.3, `typescript` 5.7, `tailwindcss` 3.4, `lucide-react`, `zustand` 5.0, `@tauri-apps/api` v2, `vite` 5.4.
- **Backend (`Cargo.toml`):** `tauri` 2.0, `serde`, `serde_json`, `thiserror`, `tokio`, `tracing`, `anyhow`.

## 2. Minimal Additions Recommended for Milestones 2–4 (Windows-First)
| Milestone | Need | Recommended Dependency / Mechanism | Avoid Adding |
| :--- | :--- | :--- | :--- |
| **Milestone 2** (Power & GPU) | Windows Power Plan (`PowerSetActiveScheme`), `SetPriorityClass`, NVAPI | `windows` crate (selective Win32 features only) + lightweight `nvapi` FFI / `nvapi` crate | Full `gpui`, .NET runtime, or `NVML` (datacenter API) |
| **Milestone 3** (Honest FPS) | ETW FPS & 1% low frame-time capture | External `PresentMon` CLI/Service (`MIT`) invoked as subprocess / IPC | Custom ETW kernel parser from scratch |
| **Milestone 3+** (Sensors) | CPU/GPU temps, clocks, fan RPM | NVAPI (GPU) + Windows PDH/WMI or optional `LibreHardwareMonitor` sidecar | Mandatory Ring0 kernel driver in core app |
| **Library DB** | Local game catalog, playtime, perf history | `rusqlite` (bundled SQLite) in `gcc-database` | External DB server, LiteDB, or ORM bloat |
| **UI Routing / Components** | Multi-page navigation & accessible controls | Lightweight `react-router-dom` (or existing Zustand tab router) + selective `shadcn/ui` primitives | Heavy component suites duplicating Tailwind |
| **Testing** | Frontend & E2E verification | `vitest` + `playwright` (when UI tests are added) | Multiple overlapping test runners |
