# Mumble Integration Options for GAMING-OCD

| Option | Engineering Cost | Maintenance | License Impact | Recommendation |
| :--- | :--- | :--- | :--- | :--- |
| **1. External Companion + Keep-Running Protection** | **Low** | **Minimal** | Zero (`BSD-3-Clause` external app) | **Selected (Phase 7)** |
| **2. Embed Mumble C++/Qt Client** | Very High | High | Must carry Qt + `dependencies.json` | Rejected |
| **3. Rebuild VoIP + Opus/SpeexDSP in Rust** | Extreme | Very High | High | Rejected (no justification) |

## Selected Companion Capabilities (Phase 7)
1. **Detect Installed Mumble:** Check standard Windows install paths (`%ProgramFiles%\Mumble\client\mumble.exe`, `%ProgramFiles(x86)%\Mumble\mumble.exe`) and `HKLM\SOFTWARE\Mumble` / `mumble://` URI registration.
2. **Detect Running Status:** Match `mumble.exe` in `ProcessFreezer::enumerate_running_processes()`.
3. **Protect Active Voice:** Add `mumble.exe` to default `keep_running` in `platform/windows/src/config.rs` so Game Mode never freezes active voice calls.
4. **Launch / URI Connect:** Spawn `mumble.exe` or `mumble://` from `GAMING-OCD`.
