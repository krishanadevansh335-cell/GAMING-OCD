# Performance Impact & Telemetry Overhead Analysis

1. **Process Suspension (`NtSuspendProcess`)**: One-time cost at game launch + zero polling overhead during gameplay (`WaitForSingleObject(hProcess, INFINITE)` blocks on kernel object with 0% CPU).
2. **Expected FPS Gains (Honest Model)**: On a laptop RTX 4070 + i9-14900HX, suspending background apps recovers CPU/RAM headroom (typically low single digits to ~5–8% unless heavy background indexing/encoding was running). Larger gains come from preventing GPU/CPU power-profile downclocking (Milestone 2).
3. **PresentMon ETW Overhead**: Captures kernel display events without DX/Vulkan DLL injection; negligible frame-time overhead when sampling at 500–1000ms intervals.
4. **PDH / NVAPI Sensors**: Querying at 1Hz uses <0.5% single-core CPU; avoid sub-100ms WMI polling (WMI queries are expensive).
