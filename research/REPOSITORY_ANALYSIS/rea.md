# Repository Analysis: REA — Reverse Engineer Anything (`morluto/rea`)

- **Canonical URL:** `https://github.com/morluto/rea`
- **Default Branch / Inspected Commit SHA:** `main` @ `db9a0300208ff52cbb981a0213ff3b60fb1cd6c8`
- **License:** `MIT` ([package.json](https://github.com/morluto/rea/blob/db9a0300208ff52cbb981a0213ff3b60fb1cd6c8/package.json), `THIRD_PARTY_NOTICES.md`)
- **Classification:** `F. OPTIONAL_COMPANION` (authorized developer/research tooling for external binary & Electron inspection; not shipped inside `GAMING-OCD` runtime)

---

## 1. What the Project Does
REA (`rea-agents` v7.0.0) is an MCP server and CLI orchestrator enabling AI coding agents to perform evidence-backed reverse engineering across native binaries, Electron/JavaScript bundles, .NET assemblies, Android APKs, and live processes.

## 2. Actual Architecture
TypeScript + Node.js (`type: "module"`) + native/JVM/Python bridges (`src/` + `bridge/`):
- **`src/`**: Extensive modular domain (`ghidra/`, `ida/`, `hopper/`, `kuna/`, `rizin/`, `dotnet/`, `electron/`, `javascript/`, `frida/`, `gdb/`, `native/`, `windows/`, `uefi/`, `process/`, `server/`).
- **`bridge/`**: Language-specific adapters:
  - `bridge/ghidra/ReaGhidraBridge.java` + activator/helpers for Ghidra headless/GUI decompilation.
  - `bridge/hopper_bridge.py`, `bridge/ida/hexrays_queries.py`, `bridge/cutter/rea_bridge.py`.
  - `bridge/mitmproxy/capture.py` for HTTP/TLS traffic inspection.
- **`native/windows/build/rea-windows-x64.node`**: Prebuilt Windows N-API native addon.
- **`scripts/electron-active-hook.cjs`**: Runtime Electron inspection hooks.

## 3. How Main Features Work Internally
- **Provider-Backed Native Analysis:** REA does not contain its own decompiler; it dispatches native binary analysis to an installed provider (**Ghidra**, **Hopper**, **IDA**, or **Kuna**) over a local bridge.
- **Static JS/Electron & .NET:** Inspects ASAR/JS bundles and .NET metadata without needing a native decompiler.
- **Evidence Discipline:** Enforces structured evidence records linking conclusions to addresses, symbols, and reproducible tool outputs.

## 4. Important Source Directories & Files
- `package.json` — `rea-agents` v7.0.0, `engines.node: "^22.23.4 || ^24.22.1 || >=26.12.1"`.
- `mcp.json`, `server.json` — MCP server definitions.
- `bridge/ghidra/` — Java Ghidra bridge (`ReaGhidraBridge.java`, etc.).
- `src/windows/`, `src/dotnet/`, `src/electron/`, `src/ghidra/` — Analysis subsystems.
- `THIRD_PARTY_NOTICES.md`, `DISCLAIMER.md`.

## 5. Main Dependencies
- Node.js (`^22.23.4 || ^24.22.1 || >=26.12.1`), MCP SDK, `rea-windows-x64.node`, optional external providers (Ghidra/Hopper/IDA/Frida).

## 6. Communication Mechanisms
- MCP over stdio (`npx rea-agents`), Java/Python bridge sockets/pipes to Ghidra/Hopper/IDA.

## 7. Security & Permission Requirements
- Local analysis tool; dynamic tracing (`frida`, `gdb`, `mitmproxy`) requires isolated environments and explicit authorization. Never use to bypass anti-cheat or DRM.

## 8. License Implications
- **MIT**: Permissive. Third-party notices apply (`THIRD_PARTY_NOTICES.md`) for bundled bridges/native artifacts.

## 9. Useful GCC Features
- **Evidence-Based Investigation Standard:** Recording exact commit SHAs, file paths, and limitations rather than guessing.
- **Authorized Compatibility Research:** Could help inspect non-anti-cheat launcher IPC/manifest formats when documentation is missing.

## 10. Recommended Integration Assessment (`F. OPTIONAL_COMPANION`)
- **Benefit:** High for developer research workflows; not a runtime feature for end-user gamers.
- **Complexity:** Medium to set up (requires Node `>=24.22.1` or `22.23.4+` and a Ghidra/Hopper/IDA install for native binaries).
- **Dependencies:** Node.js version constraint + Java/Ghidra for native binaries.
- **License / Security Implications:** MIT; must strictly respect anti-cheat/DRM boundaries.
- **Maintenance Burden / Performance Overhead:** Zero in GCC runtime.
- **Windows / Linux Compatibility:** Cross-platform.
- **Testing Requirements:** N/A for GCC runtime.

## 11. What Should Not Be Copied
- Do not bundle `rea-agents` or native hooking scripts (`electron-active-hook.cjs`) into the `GAMING-OCD` desktop binary.

## 12. Known Limitations
- Confirmed locally: `package.json` requires Node `^22.23.4 || ^24.22.1 || >=26.12.1` (this PC has `v24.14.0`), and native binary analysis requires an external Ghidra/Hopper/IDA provider (not installed on this PC).

## 13. Evidence & Source References
- `https://github.com/morluto/rea` @ `db9a0300208ff52cbb981a0213ff3b60fb1cd6c8` (`main`)
- Inspected files: `package.json`, `README.md`, `src/`, `bridge/ghidra/`
