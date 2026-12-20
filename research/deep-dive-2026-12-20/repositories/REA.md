# REA

- Source pin: `morluto/rea`, branch `main`, commit `56aea0047f7be0c13ec16419cfd1a9aa697bcfaa`. Root `LICENSE` is MIT. The older pin in `research/REA_INVESTIGATION.md` refers to an earlier study and is not the pin used here.
- Tooling repo rather than product engine: JavaScript/Electron/.NET/native analysis adapters and MCP/CLI with optional Ghidra/IDA providers. It only helps where behavior depends on an authorized shipped artifact.
- Evidence: `src/cli.ts` composes CLI analysis ports; `src/cliBuiltinArguments.ts` parses built-in options; `native/windows/src/` contains Windows process/filesystem helpers. Package metadata defines the application tooling stack and `docs/` documents supported artifact analyses. This source inspection was static only; REA was not installed or run.
- All requested applications are source repositories, so normal source inspection is primary. Never use it for anti-cheat, DRM, authentication or access-control bypass.


## Architecture sketch

```mermaid
flowchart LR
  CLI[REA CLI] --> App[Analysis application services]
  App --> Ports[Artifact reader / instrumentation ports]
  Ports --> Static[Static parsers]
  Ports --> Native[Windows helpers or optional tools]
  App --> Result[Structured findings and reports]
```

**Dependencies, tests, and limits:** TypeScript/Node plus native Windows components and optional analysis-tool integrations. Repository tests and docs exist; none were executed. Artifact support is specialized and may require separately installed authorized tools. Since the investigated products publish source, REA adds no evidence here and remains unrun.
