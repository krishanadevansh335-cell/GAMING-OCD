# Feature Analysis: System Informer (`winsiderss/systeminformer`)

- **Canonical URL:** `https://github.com/winsiderss/systeminformer`
- **Branch / Commit SHA:** `master` @ `aed25f60f0089bd0d403a95c88d48ff55d1f44db`
- **License:** `MIT` (`LICENSE.txt`)
- **Windows Classification:** `WINDOWS_NATIVE`
- **Integration Method:** `D. INDEPENDENT_REIMPLEMENTATION` (user-mode NT/Win32 APIs in Rust) / `E. RESEARCH_ONLY` (kernel driver rejected)

---

## 1. Repository Purpose & Architecture
Advanced Windows process, service, handle, and system-resource inspector (formerly Process Hacker).
- **`phnt/`**: Comprehensive Windows NT native API headers (`NtQuerySystemInformation`, `NtSuspendProcess`, `NtResumeProcess`).
- **`phlib/`**: Reusable C user-mode library for process tree enumeration, token/privilege inspection, and service control.
- **`SystemInformer/`**: Main Win32 C GUI.
- **`KSystemInformer/` & `kphlib/`**: Optional kernel driver for protected-process inspection.

## 2. Reusable User-Mode Techniques (No Kernel Driver)
- `NtQuerySystemInformation(SystemProcessInformation)` or `CreateToolhelp32Snapshot` for process parent-child trees (critical for tracking game launchers spawning child game binaries).
- `NtSuspendProcess` / `NtResumeProcess` (already implemented in `platform/windows/src/process_freezer.rs`).
- `OpenProcessToken` / `GetTokenInformation` for checking whether a process is elevated or protected before attempting operations.
- Win32 `Job Objects` (`CreateJobObjectW` / `AssignProcessToJobObject`) for grouping launched non-anti-cheat helper processes.

## 3. Security & License Implications
- **MIT License**: Compatible with `GAMING-OCD`.
- **Driver Boundary:** **Never** ship `KSystemInformer` or any custom kernel driver in `GAMING-OCD` — kernel drivers require EV code signing and create anti-cheat/stability risks. Use documented user-mode APIs in `platform/windows` only.
