# Integration Matrix (Classifications A–G)

| Component / Project | Class | Benefit | Complexity | License Impact | Security Impact | Maintenance | Overhead | Win / Linux | Testing |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **PresentMon** | `A. DIRECT_INTEGRATION` | High (ETW FPS & 1% low) | Low–Med | `MIT` (Compatible) | May need Perf Log Users / prompt | Low | Low | Win only | Capture CSV/IPC parser tests |
| **OBS Studio** (`obs-websocket`) | `A. DIRECT_INTEGRATION` | Med (stream/rec control) | Low | Clean WS boundary (no `libobs`) | Local WS auth token | Low | Negligible | Win + Linux | Mock WS integration tests |
| **Proton** (via Steam) | `A. DIRECT_INTEGRATION` | High (Linux phase) | Low | External runtime | Standard Steam | None | None | Linux only | Linux phase E2E |
| **Heroic / Legendary / gogdl / Nile** | `C. ADAPTER_IMPLEMENTATION` | High (Epic/GOG/Amazon) | Med | Process boundary avoids `GPL-3.0` | Sanitize CLI args; protect tokens | Low | Scan-only | Win + Linux | Mock CLI JSON fixtures |
| **LibreHardwareMonitor** | `C. ADAPTER_IMPLEMENTATION` | Med (CPU/fan Ring0 sensors) | Med | `MPL-2.0` (keep as sidecar) | Requires Admin / Ring0 driver | Med | Low | Win only | Sidecar IPC schema tests |
| **Feral GameMode** | `C. ADAPTER_IMPLEMENTATION` | High (Linux Game Mode) | Low | D-Bus avoids linking | Standard `gamemoded` | Low | Negligible | Linux only | D-Bus mock tests |
| **Playnite** | `E. ARCHITECTURE_REFERENCE` | High (`PlayController`, schema) | Low | `MIT` | Unprivileged model | None | None | Ref only | Schema & state tests |
| **Atlas OS** | `E. ARCHITECTURE_REFERENCE` | Med (tweak catalog model) | Low | No code copied (`GPL-3.0`) | Rejects OS-wide debloat | None | None | Ref only | N/A |
| **optimizerDuck** | `E. ARCHITECTURE_REFERENCE` | High (risk ratings & backups) | Low | No code copied (`GPL-3.0`) | Rejects always-admin | None | None | Ref only | Rollback journal tests |
| **CapFrameX** | `E. ARCHITECTURE_REFERENCE` | Med (1% low math, benchmark UX) | Low | `MIT` | None | None | None | Ref only | Percentile math unit tests |
| **winutil** | `E. ARCHITECTURE_REFERENCE` | Low–Med (individual scripts) | Low | `MIT` | Must audit per-script | None | None | Ref only | N/A |
| **Bazzite / Bottles** | `E. ARCHITECTURE_REFERENCE` | High (future Linux phase) | Low | `Apache-2.0` / `GPL-3.0` | None on Windows | None | None | Linux ref | Deferred to Linux phase |
| **Mumble / MangoHud / OpenRGB** | `F. OPTIONAL_COMPANION` | Low–Med (voice/overlay/RGB) | Low | Clean process/TCP/CLI boundary | TCP `6742` local only | Low | Negligible | Win / Linux | Optional companion checks |
| **REA / Ghidra / Awesome-REA** | `F. OPTIONAL_COMPANION` | High (dev RE workflow) | Med | External dev tools only | Never touch AC/DRM | None | None | Dev only | N/A |
| **EarTrumpet** (code reuse) | `G. REJECTED` | None (use Win32 Core Audio directly) | N/A | **Custom Excluded Entities clause** | N/A | N/A | N/A | N/A | N/A |
