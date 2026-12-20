# Irori

- Source pin: `irori-app/irori`, branch `main`, commit `4408074f062edbf41335ca8c70eff8d8546a260b`. Workspace manifest says GPL-3.0-or-later, Rust edition 2024 and minimum Rust 1.95.
- Source/repo structure is workspace crates, docs, packaging, tests and fuzz; AGENTS emphasizes standard-library/existing-crate reuse and bounded modules. README claims wide providers and imports from Heroic/Lutris/Bottles/Faugus/Playnite, plus optional integrations kept disabled until enabled.
- Useful patterns: import without mutating source launcher, pinned toolchain, capability-conscious optional integrations and explicit measurements. Claims of RAM/CPU are author benchmarks, not GCC measurements.
- Evidence: root `Cargo.toml` defines `crates/*` and excludes vendored GPUI/gilrs/fuzz workspaces; `crates/xbox/src/{api,auth,friends,model}.rs` shows provider separation; `packaging/flatpak/app.irori.Irori.yml` declares runtime filesystem/display permissions and notes XWayland requirements. Packaging tests exist under `packaging/test_*.py`; `fuzz/README.md` lists fuzz targets.
- GCC decision: architecture reference; GPL prevents direct incorporation and GPUI must not replace Tauri. Author benchmark claims are not GCC evidence.


## Architecture sketch

```mermaid
flowchart LR
  GPUI[GPUI application] --> Domain[Irori workspace crates]
  Domain --> Provider[Store and launcher adapters]
  Domain --> Import[External library import]
  Provider --> Runtime[Native / Wine / Proton / emulators]
  Package[Flatpak and OS packaging] --> Caps[Declared platform capabilities]
```

**Dependencies, tests, and limits:** Rust 2024 (minimum 1.95), GPUI, GTK-related/platform crates and many provider integrations. Packaging tests and fuzz targets are present but were not run. Provider breadth and benchmark values in project materials are author claims. GPL-3.0-or-later prevents direct integration.
