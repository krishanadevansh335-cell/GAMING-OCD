# PresentMon Integration (Self-Contained Engine)

GAMING-OCD integrates **Intel PresentMon** (`MIT` license, `https://github.com/GameTechDev/PresentMon`) as a built-in Windows frame-monitoring engine so users do **not** need to install or configure PresentMon separately.

## Stage 1 — Bundled Sidecar (Implemented)

- **Pinned release:** `v2.6.1` (`PresentMon-2.6.1-x64.exe`, 980,320 bytes)
- **Authenticode signature:** `Valid` (`CN=Intel Corporation, O=Intel Corporation, S=California, C=US`)
- **SHA-256:** `809C339627136CB618B1C702A330045614D90BED42A9A4C74F0D817D8142845A`
- **License & notices** (bundled to `licenses/` on Windows via [tauri.windows.conf.json](../apps/desktop/src-tauri/tauri.windows.conf.json)):
  - [PresentMon-LICENSE.txt](../apps/desktop/src-tauri/binaries/PresentMon-LICENSE.txt) (MIT, Copyright © 2017–2024 Intel Corporation)
  - [PresentMon-NOTICE.txt](../apps/desktop/src-tauri/binaries/PresentMon-NOTICE.txt)
  - [PresentMon-THIRD_PARTY.txt](../apps/desktop/src-tauri/binaries/PresentMon-THIRD_PARTY.txt)
  - *Branch note:* Reconcile `build` (`ba198ea`, which only had `PRESENTMON-LICENSE.txt`) with this three-file layout when merging or updating `build`.
- **Automatic resolution** (`apps/desktop/src-tauri/src/commands/frames.rs`):
  1. Bundled sidecar next to the desktop executable (`PresentMon.exe` in MSI/NSIS installs).
  2. Dev workspace path (`apps/desktop/src-tauri/binaries/PresentMon-x86_64-pc-windows-msvc.exe` in debug builds).
- **Normal-privilege design & ETW capability check:**
  - GCC stays at normal Windows privileges for all launcher and UI operations.
  - `get_frame_capture_status` performs a read-only token check (`TokenElevation` and `CheckTokenMembership` for `WinBuiltinPerfLoggingUsersSid`) and returns `etw_permission_state` (`granted`, `denied`, `unknown`, `unsupported`).
  - When ETW access is `denied`, the Performance page displays administrator-authorized setup guidance without silently elevating privileges or altering Windows groups:
    ```powershell
    Add-LocalGroupMember -Group "Performance Log Users" -Member $env:USERNAME
    ```
    *(Sign out and back in after an administrator runs this once.)*
- **Unique session isolation & shutdown:**
  - Each capture uses a unique session name (`GAMING-OCD-PM-<pid>-<8hex>`).
  - `--stop_existing_session` is intentionally **omitted** so GCC never terminates unrelated ETW sessions.
  - `--terminate_on_proc_exit` stops capture when the verified target game exits.
  - `stop_active_capture()` fires a `tokio::sync::oneshot` shutdown signal on `RunEvent::Exit` to kill the child process immediately on application exit.
  - Live captures intentionally omit `--timed` because they track the full game session; `--timed <seconds>` is reserved for manual CLI smoke tests.
- **Persistence:** Completed sessions with `samples > 0` are saved in SQLite (`performance_benchmarks`, schema v4) and surfaced in the **Benchmark history** panel on the Performance page.

### Calculation Methodology (`crates/gcc-telemetry/src/frame_monitor.rs`)

- **Presented FPS:** Calculated from `MsBetweenPresents` on a single `SwapChainAddress` for the verified target PID. Current FPS uses intervals received in the last 1 second.
- **Displayed FPS:** Calculated separately from `MsBetweenDisplayChange` when PresentMon reports display timing and the frame is not marked `Dropped`.
- **Average FPS:** `1000 * count / sum(presented_ms)` over the retained rolling window (capped at **6,000** frames).
- **1% & 0.1% lows:** `1000 / mean(slowest N presented intervals)` where `N = ceil(samples * fraction)`.
- **Stutter count:** Frames in the retained window slower than `max(33.3 ms, 2.0 * median_ms)`.
- **Frametime graph:** Bounded to the latest 120 presented intervals.

### Pending Manual Verification

- **Authorized live game capture:** Run on a Windows session where the account is in `Performance Log Users` (or elevated) and confirm real DX11/DX12/Vulkan FPS & frametime rows save to SQLite.
- **Clean Windows installer test:** Install the packaged MSI/NSIS build on a clean Windows machine without PresentMon installed separately and verify sidecar resolution, `licenses/` files, and capture lifecycle.

## Stage 2 — Native `PresentData` C++/Rust FFI (Deferred)

Upstream PresentMon separates `PresentData/` (ETW consumer), `PresentMonService/`, and `PresentMonAPI2/` (requires the service, so not self-contained alone). Keep the verified **Stage 1 `v2.6.1` sidecar** unless native embedding provides a clear advantage and passes side-by-side parity tests.
