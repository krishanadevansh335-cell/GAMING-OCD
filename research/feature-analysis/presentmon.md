# Feature Analysis: Intel PresentMon (`GameTechDev/PresentMon`)

- **Canonical URL:** `https://github.com/GameTechDev/PresentMon`
- **Branch / Commit SHA:** `main` @ `e580ac87f21ce7885df7bce46d5022ad789a2eac`
- **License:** `MIT` (`LICENSE.txt`)
- **Windows Classification:** `WINDOWS_NATIVE`
- **Integration Method:** `B. OFFICIAL_INTEGRATION` (CLI/Service IPC) / `A. DIRECT_DEPENDENCY` (`PresentMonAPI2`)

---

## 1. Repository Purpose & Architecture
Intel PresentMon captures Windows display presentation events via Event Tracing for Windows (ETW) across DX9, DX10, DX11, DX12, OpenGL, and Vulkan without DLL injection.
- **`PresentData/`**: Low-level ETW session & trace consumer (`PMTraceSession`, `PMTraceConsumer`).
- **`IntelPresentMon/PresentMonService/`**: Background Windows service managing ETW sessions and streaming metrics over shared memory/named pipes.
- **`IntelPresentMon/PresentMonAPI2/` & `PresentMonAPI2Loader/`**: C/C++ client API for querying FPS, frame times, CPU/GPU busy times, and display latency per PID.
- **`PresentMon/`**: Standalone CLI executable (`PresentMon-*.exe`) emitting CSV or console telemetry.

## 2. Execution Flow & Windows APIs
1. Opens an ETW trace session (`StartTraceW` / `OpenTraceW` / `ProcessTrace`) subscribing to DXGI/D3D/DXGKRNL providers.
2. Correlates `Present` start/stop, `AppRenderSubmit`, and `Display` flip events by swapchain + PID.
3. Exposes per-frame `FrameTime`, `CPUBusy`, `GPUBusy`, `DisplayLatency` via `PresentMonAPI2` or CLI CSV output.

## 3. Permissions & Known Limitations
- **Permissions:** ETW kernel/DXGKRNL tracing requires **Administrator** OR membership in the Windows **Performance Log Users** group (or `PresentMonService` installed once with admin rights, after which unprivileged clients query it!).
- **Overhead:** Designed for low-overhead continuous telemetry; zero DLL injection (safe with anti-cheat).

## 4. Integration Recommendation for GAMING-OCD
- **Primary Milestone 3 Telemetry Integration (`gcc-telemetry`):** Bundle/invoke `PresentMon` (`MIT`, retain Intel copyright notice) or connect to `PresentMonService` via `PresentMonAPI2` FFI from Rust so `GAMING-OCD` can measure real before/after FPS and 1% low deltas.
