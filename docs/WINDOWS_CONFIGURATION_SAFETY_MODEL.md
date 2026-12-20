# GCC Windows Configuration Safety Model

## 1. Hard Guardrails (Never Allowed by Default)
GCC **must never** disable or break:
- **Windows Defender / Security Center**
- **Windows Update** (`wuauserv`, `BITS`, `UsoSvc`)
- **Anti-Cheat Services** (EasyAntiCheat, BattlEye, Vanguard, etc.)
- **Core Networking, Audio, or GPU Driver Services**

## 2. Pre-Flight & Execution Guarantees
1. **No Arbitrary Script Execution:** Reject `irm ... | iex` and raw `[scriptblock]::Create(...)` from UI/config. All operations map to typed Rust adapters.
2. **Dynamic Snapshot Before Apply:** Unlike WinUtil's static `OriginalValue` defaults, GCC records the **actual** prior value before mutating.
3. **Optional System Restore Point:** Offer/create a Windows Restore Point before batch changes.
4. **Dry-Run Preview:** Show exact registry keys, services, and packages that will change before user confirmation.
5. **Post-Apply Verification:** Re-read the target registry key/service/power plan after applying and mark the operation `Verified` or `Failed`.
6. **Atomic Journal & Rollback:** Persist state changes to a local recovery journal so interrupted or unwanted changes can be rolled back cleanly.
