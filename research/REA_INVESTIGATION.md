# REA Investigation Report (`morluto/rea`)

- **Inspected Repository:** `https://github.com/morluto/rea` (`main` @ `db9a0300208ff52cbb981a0213ff3b60fb1cd6c8`)
- **Awesome-REA Companion:** `https://github.com/reacher-z/Awesome-REA` (`main` @ `f68cbccb0ecf250d03b7a141e773b7c5eb7655a3`)
- **Local Tooling Check:**
  - `rea` CLI / MCP server: **Not attached / not installed in current session**.
  - Node.js version on host: `v24.14.0` (note: `rea/package.json` specifies `"node": "^22.23.4 || ^24.22.1 || >=26.12.1"`).
  - Native decompiler providers (Ghidra, Hopper, IDA, Kuna): **Not installed in host `PATH`**.

---

## 1. Architecture & Capabilities Inspected in Source
From `rea/package.json`, `rea/README.md`, `rea/src/`, and `rea/bridge/`:
1. **MCP Server & CLI (`scripts/rea.mjs`, `mcp.json`, `server.json`):** Exposes structured reverse-engineering tools to coding agents over stdio MCP.
2. **Multi-Target Frontends (`src/`):**
   - `src/electron/` & `src/javascript/` — Static analysis of Electron ASAR archives and bundled JS without requiring a native decompiler (`scripts/electron-active-hook.cjs` for runtime hooks).
   - `src/dotnet/` — .NET assembly metadata/IL inspection (relevant for inspecting .NET Windows tools like Playnite, LibreHardwareMonitor, CapFrameX when needed, though all three are open-source).
   - `src/ghidra/`, `src/ida/`, `src/hopper/`, `src/kuna/`, `src/rizin/` — Native binary analysis adapters.
3. **Native Bridges (`bridge/`):**
   - `bridge/ghidra/ReaGhidraBridge.java` (+ `ReaGhidraBundleActivator.java`, `ReaGhidraAnalysisOptions.java`) connects REA to Ghidra's headless/GUI engine.
   - `native/windows/build/rea-windows-x64.node` provides Windows process/memory inspection primitives.

## 2. How REA Fits GAMING-OCD
- **Open-Source Targets:** For all 20 repositories in this research phase, full source code, build manifests, and tests are publicly available. Source inspection is authoritative and faster/cleaner than decompilation.
- **Compiled / Closed-Source Targets (Future Use):** REA is valuable if GCC ever needs to inspect **documented-lacking Windows launcher IPC/manifest formats** (e.g., EA App local cache schemas, NVIDIA App / Broadcast local IPC, or proprietary RGB/fan SDK DLL exports) — strictly within authorized boundaries.

## 3. Limitations & Guardrails
- **Hard Provider Requirement:** Native binary analysis in REA requires an external provider (Ghidra + JDK, Hopper, IDA, or Kuna).
- **Node Version Requirement:** Requires Node `^22.23.4 || ^24.22.1 || >=26.12.1`; host currently runs `v24.14.0`.
- **Prohibited Uses:** Never use REA to inspect, hook, or bypass anti-cheat drivers (`EasyAntiCheat`, `BattlEye`, `Vanguard`, `EA Javelin`), DRM, or licensing checks.
