# Unresolved Questions & Open Verification Items

1. **PresentMon Permissions on Target PC:** Verify whether `PresentMon` / `PresentMonService` requires adding the standard user to Windows *Performance Log Users* or a one-time UAC service install.
2. **NVAPI Laptop dGPU Behavior:** Verify on the RTX 4070 Laptop GPU (Optimus / MUX switch) whether NVAPI power-preference calls behave identically in Hybrid vs dGPU-only mode.
3. **Acer PredatorSense / OEM Power Modes:** Verify whether Windows `PowerSetActiveScheme` interacts with Acer PredatorSense thermal profiles or requires OEM-safe fallback to High Performance / Windows Power Mode slider.
4. **Live Milestone 1 Verification:** Confirm `NtSuspendProcess` + `WaitForSingleObject` handoff watcher with `Apex Legends` (`1172470`) + Discord active once Rust/MSVC is installed.
