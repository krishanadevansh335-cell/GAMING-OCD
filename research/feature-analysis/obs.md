# Feature Analysis: OBS Studio (`obsproject/obs-studio`)

- **Canonical URL:** `https://github.com/obsproject/obs-studio`
- **Branch / Commit SHA:** `master` @ `6b658101861d406e6e5c0e2d3c99fa094a0bfde4`
- **License:** `GPL-2.0` (`COPYING`)
- **Windows Classification:** `WINDOWS_NATIVE` / `CROSS_PLATFORM`
- **Integration Method:** `B. OFFICIAL_INTEGRATION` (`obs-websocket` v5 protocol)

---

## 1. Repository Purpose & Architecture
Open-source video recording and live streaming studio (`libobs`, `libobs-d3d11`, `libobs-winrt`, `frontend/`, `plugins/`). Includes built-in `obs-websocket` (v5) server since OBS 28+.

## 2. Integration Mechanism for GAMING-OCD
- Communicate with a user's running OBS Studio instance over **`obs-websocket` v5** (`ws://127.0.0.1:4455`, authenticated JSON RPC):
  - `StartRecord` / `StopRecord` / `SaveReplayBuffer`
  - `StartStream` / `StopStream`
  - `GetSceneList` / `SetCurrentProgramScene`
  - `GetStats` (CPU, FPS, dropped frames)
- **License Safety:** Communicating over WebSocket avoids linking `libobs` (`GPL-2.0`), preserving `GAMING-OCD`'s `MIT` license.
- **Process Safety:** Protect `obs64.exe` in `keep_running` when streaming/recording is active.
