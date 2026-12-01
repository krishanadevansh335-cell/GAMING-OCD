# Feature Analysis: AutoHotkey (`AutoHotkey/AutoHotkey`)

- **Canonical URL:** `https://github.com/AutoHotkey/AutoHotkey`
- **Branch / Commit SHA:** `alpha` / `HEAD` @ `d0e279d8eabfa894f7bc9b3c0762524dafd5dcdc`
- **License:** `GPL-2.0` (`license.txt`)
- **Windows Classification:** `WINDOWS_NATIVE`
- **Integration Method:** `D. INDEPENDENT_REIMPLEMENTATION` (native Win32 `RegisterHotKey` / Tauri shortcut plugin in Rust) / `F. REJECTED` (code reuse)

---

## 1. Repository Purpose & Architecture
C++ Windows scripting and automation engine (`source/hook.cpp`, `source/hotkey.cpp`, `source/keyboard_mouse.cpp`) using low-level Win32 hooks (`WH_KEYBOARD_LL`, `WH_MOUSE_LL`) and `RegisterHotKey`.

## 2. Integration Decision for GAMING-OCD
- **Do Not Embed AutoHotkey (`GPL-2.0`):** Embedding AHK or running arbitrary `.ahk` macro scripts introduces both `GPL-2.0` obligations and **anti-cheat risk** (macro/input injection hooks like `WH_KEYBOARD_LL` / `SendInput` are closely scrutinized by Vanguard/EAC/BattlEye).
- **Safe Alternative:** For simple `GAMING-OCD` overlay/launcher hotkeys (e.g., toggle Game Mode or open Control Center), use standard Windows `RegisterHotKey` (or `tauri-plugin-global-shortcut`) in Rust — zero input synthesis, zero anti-cheat conflict, zero GPL taint.
