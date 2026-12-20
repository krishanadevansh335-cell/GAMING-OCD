# Heronite

- Source pin: `RafaelGoulartB/Heronite`, branch `main`, commit `113680b33877e6e4d50f33778220611127e2af34`. `Cargo.toml` says GPL-3.0-only; version 2.3.0, Rust 2021 workspace.
- Repository has Rust workspace (`app/`, `crates/`, `extensions/`, `vendor/`, `packaging/`); docs specify GPUI/GPUI Kit. README evidence describes session stats, console mode, saves/backups, metadata sources/extensions and `heronite://` links.
- Security evidence: repository SECURITY page flags integrity verification of downloaded store tools as a concern/advisory (GHSA-3wrr-gx8r-rf2q). This is a warning to design signed/checksummed downloads, not a pattern to copy.
- Evidence: workspace root `Cargo.toml` lists `app`, `crates/*`, and `vendor/gpui-zoom`; `crates/xbox/src/{lib,details,files}.rs` models installed Xbox packages and install details; application/provider code is divided into workspace crates. `SECURITY.md` records the store-tool download integrity advisory (GHSA-3wrr-gx8r-rf2q).
- GCC decision: provider/extensions, safe mode, lazy console mode and session model are useful concepts; no GPL code, branding or layout reuse. Download integrity must be verified with signed/checksummed artifacts before use.


## Architecture sketch

```mermaid
flowchart LR
  GPUI[GPUI application] --> App[App crate]
  App --> Providers[Store/provider crates]
  Providers --> Tools[Store clients and runtimes]
  App --> Data[Local data and session records]
  App --> Extensions[Extension/tool boundary]
```

**Dependencies, tests, and limits:** Rust 2021, GPUI/GPUI Kit and provider/store crates. Workspace and packaging evidence exists; test execution and runtime resource use were not measured. The security advisory around downloaded tool integrity is a material supply-chain limit. GPL-3.0-only prohibits copying code into MIT GCC.
