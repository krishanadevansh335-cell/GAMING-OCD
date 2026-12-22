# PresentMon Integration (Self-Contained Engine)

GAMING-OCD integrates **Intel PresentMon** (`MIT` license, `https://github.com/GameTechDev/PresentMon`) as a built-in Windows frame-monitoring engine so users do **not** need to install or configure PresentMon separately.

## Stage 1 — Bundled Sidecar (Implemented)

- **Pinned release:** `v2.6.1` (`PresentMon-2.6.1-x64.exe`, 980,320 bytes)
- **SHA-256:** `809C339627136CB618B1C702A330045614D90BED42A9A4C74F0D817D8142845A`
- **License & notice:** [PRESENTMON-LICENSE.txt](../apps/desktop/src-tauri/binaries/PRESENTMON-LICENSE.txt) (MIT, Copyright © 2017–2024 Intel Corporation), bundled in Windows installers alongside the sidecar.
- **Packaging:** Configured exclusively in [tauri.windows.conf.json](../apps/desktop/src-tauri/tauri.windows.conf.json) via Tauri 2 `externalBin`, so Linux/Bazzite builds never depend on Windows binaries.
- **Automatic resolution** (`apps/desktop/src-tauri/src/commands/frames.rs`):
  1. Bundled sidecar next to the desktop executable (`PresentMon.exe` in MSI/NSIS installs).
  2. Dev workspace path (`apps/desktop/src-tauri/binaries/PresentMon-x86_64-pc-windows-msvc.exe`).
  3. Optional `PATH` fallback (`PresentMon.exe`).
  4. Optional caller override (not exposed in the normal UI).
- **Lifecycle & cleanup:**
  - Dedicated ETW session name: `GAMING-OCD-PresentMon` (with `--stop_existing_session` so stale crashed GCC sessions recover without affecting other ETW tools).
  - `--terminate_on_proc_exit` stops capture when the verified target game exits.
  - Stopping capture or closing the Performance page terminates the child process immediately.
  - `stderr` is captured to surface explicit ETW permission errors without silently elevating privileges.

### Calculation Methodology (`crates/gcc-telemetry/src/frame_monitor.rs`)

- **Presented FPS:** Calculated from `MsBetweenPresents` on a single `SwapChainAddress` for the verified target PID. Current FPS uses intervals received in the last 1 second.
- **Displayed FPS:** Calculated separately from `MsBetweenDisplayChange` when PresentMon reports display timing and the frame is not marked `Dropped`.
- **Average FPS:** `1000 * count / sum(presented_ms)` over the retained rolling window (capped at **6,000** frames).
- **1% & 0.1% lows:** `1000 / mean(slowest N presented intervals)` where `N = ceil(samples * fraction)`.
- **Stutter count:** Frames in the retained window slower than `max(33.3 ms, 2.0 * median_ms)`.
- **Frametime graph:** Bounded to the latest 120 presented intervals.

### Windows ETW Permissions

Bundling PresentMon does **not** grant ETW privileges. On Windows, capturing DXGI/D3D/DXGKRNL ETW events requires either:
- Running GAMING-OCD as **Administrator**, or
- Adding the Windows user account to the **`Performance Log Users`** group (recommended over always-admin).

GCC does not silently elevate or alter Windows permissions. If ETW access is denied, the UI displays explicit guidance.

## Stage 2 — Native `PresentData` C++/Rust FFI (Architecture Evaluation)

Upstream PresentMon separates three layers:
1. **`PresentData/`:** Low-level ETW trace session & consumer (`PMTraceSession`, `PMTraceConsumer`) — no GUI, no separate service required.
2. **`IntelPresentMon/PresentMonService/`:** Background Windows service holding ETW sessions and streaming metrics over IPC.
3. **`IntelPresentMon/PresentMonAPI2/`:** Client DLL that communicates with `PresentMonService` — **not self-contained** on its own without installing/running the service.

### Evaluation for Embedding `PresentData` Directly

| Aspect | Findings |
| --- | --- |
| Build toolchain | Requires MSVC C++20, Windows SDK ETW headers (`tdh.lib`, `evntrace.h`), and CMake/MSBuild integration via `cc` or `cmake` crate. |
| C-ABI boundary | Wrap `PMTraceSession` + `PMTraceConsumer` behind a minimal C header (`gcc_pm_start(pid)`, `gcc_pm_poll(buf, cap)`, `gcc_pm_stop(handle)`). |
| Thread safety | Run `ProcessTrace()` on a dedicated native thread pushing fixed-size POD frame records into a bounded lock-free ring buffer; Rust owns polling and `FrameWindow` aggregation. |
| ETW cleanup | RAII `Drop` on the Rust handle must call `ControlTraceW(..., EVENT_TRACE_CONTROL_STOP)` to avoid leaking kernel sessions. |
| Linux / Bazzite | Keep behind `#[cfg(target_os = "windows")]`; Linux will use a separate provider (MangoHud) behind the same `gcc-telemetry` `FrameStats` contract. |
| Recommendation | Keep the **Stage 1 `v2.6.1` sidecar** as the default shipping provider until an embedded `PresentData` C-ABI wrapper passes side-by-side parity tests against `PresentMon-2.6.1-x64.exe` on real DX11/DX12/Vulkan games. |
