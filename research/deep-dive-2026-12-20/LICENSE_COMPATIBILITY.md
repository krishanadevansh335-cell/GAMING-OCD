# License compatibility

GCC is MIT. MIT permits linking with many licenses but imposes notice/attribution obligations and does not override copyleft source-distribution duties. This report is engineering triage, not legal advice.

- Keep GPL/AGPL repos as source references or independent applications. Do not copy code, assets, icons or distinctive interface layouts.
- Heroic can be integrated through its user-installed registered URI or documented external CLI boundary without importing its GPL Electron source.
- Stoat/Spacebar are not vendored. A separately operated service still must satisfy its server/client license, trademark and deployment obligations; separately deployed is not a blanket license exemption.
- Playnite MIT permits code reuse subject to preserving notices, but this study recommends reimplementing small interfaces in Rust rather than importing .NET/WPF dependencies.
- Pin-level direct license findings: Playnite MIT; ZeroHook and GameHub GPL-3.0; Heroic GPL-3.0; Heronite GPL-3.0-only; Irori GPL-3.0-or-later; RyTuneX and Free Games Claimer AGPL-3.0-only; Stoat backend AGPL-3.0 with explicit per-crate exceptions; Stoat web and self-hosted AGPL-3.0; REA MIT; requested Spacebar meta repository AGPL-3.0. These were checked in the separate source checkouts at the commits in [the index](MASTER_REPOSITORY_INDEX.md).
- Direct repository license checks do not clear transitive dependency, bundled tool, asset, font or store API obligations. Inspect lockfiles and package metadata at the exact release, generate an SBOM, and retain notices before shipping. This report does not grant permission to reuse any third-party code or branding.
