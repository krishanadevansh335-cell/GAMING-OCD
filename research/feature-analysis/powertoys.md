# Feature Analysis: Microsoft PowerToys (`microsoft/PowerToys`)

- **Canonical URL:** `https://github.com/microsoft/PowerToys`
- **Branch / Commit SHA:** `main` @ `b7ca2261e25789ad8b93efb81baa9273fab94b13`
- **License:** `MIT` (`LICENSE`)
- **Windows Classification:** `WINDOWS_NATIVE`
- **Integration Method:** `E. RESEARCH_ONLY` (modular runner/settings architecture reference)

---

## 1. Repository Purpose & Architecture
Suite of Windows power-user utilities (`src/runner/`, `src/modules/`, `src/settings-ui/`, `src/common/`).
- **`src/runner/`**: C++ background host launching and coordinating independent modules.
- **`src/modules/`**: Isolated feature DLLs/processes (FancyZones, Keyboard Manager, Awake, PowerToys Run).
- **`src/settings-ui/`**: WinUI 3 settings interface communicating with the runner over named pipes / JSON config.

## 2. Useful Patterns for GAMING-OCD
- **Modular Feature Isolation:** Toggling Game Mode, Telemetry, or Audio modules independently without crashing the core runner.
- **Awake / Power-Keepalive Pattern:** Keeping display/system awake during downloads or game sessions via `SetThreadExecutionState` (Windows native, unprivileged).
- **Startup Task Registration:** Cleanly registering Windows login startup via Task Scheduler / `StartupTask` without requiring admin.

## 3. License & Limitations
- **MIT License**: Compatible, though C++/WinRT + WinUI 3 code does not map directly to Rust + React/Tauri 2.
