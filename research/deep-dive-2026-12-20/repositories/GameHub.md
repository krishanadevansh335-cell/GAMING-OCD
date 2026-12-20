# GameHub

- Source pin: `tkashkin/GameHub`, branch `master`, commit `9327885393f022fd1cccb219a19c0f87ae5e0f5a`. `COPYING` is GPL-3.0.
- Stack evidence: Vala + GTK3/elementary stack from `meson.build`, `meson_options.txt`, and `INSTALL.md`. `src/app.vala` is the app entry; `src/utils/` contains filesystem, image cache, parsing, downloader and gamepad helpers; source-specific integrations live in `src/data/` (verify each provider's current completeness before depending on it). It integrates Steam, GOG, Humble and Wine-related tooling per README.
- Architectural value: Linux desktop-native provider abstraction and store collection. Limitations include older GTK/desktop integration and distro packaging/runtime dependencies; not evidence of current Bazzite correctness.
- GCC decision: study only; keep Tauri and build Rust/Linux capability adapters. Do not reuse UI/source. Exact local persistence schema and current automated test coverage are not fully mapped in this pass; treat them as open items rather than claims.


## Architecture sketch

```mermaid
flowchart LR
  GTK[GTK UI] --> App[Vala application core]
  App --> Data[Store data/provider modules]
  Data --> FS[Filesystem and store APIs]
  App --> Cache[Local game/artwork state]
  App --> Launch[Installed game or Wine wrapper]
```

**Dependencies, tests, and limits:** Vala, GTK, GLib/GIO and Meson; Linux desktop packaging includes distro/runtime assumptions. The repository provides build documentation but this pass did not establish a comprehensive automated test suite. CPU/RAM overhead and current Bazzite runtime behavior were not measured. GPL-3.0 prevents direct source integration into the MIT GCC tree.
