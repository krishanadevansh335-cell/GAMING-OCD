# Dependency audit

## Proposed integration SBOM (research only)

No external runtime dependency is approved by this study.

| Candidate | License observed | Boundary | Decision |
|---|---|---|---|
| Playnite source | MIT | not imported | Reimplement provider/action models; preserve attribution if any code/schema is later adapted |
| Heroic source | GPL-3.0-only | external app/protocol/CLI | Do not copy or link source into MIT GCC; external process boundary is preferred |
| ZeroHook source | GPL-3.0 | research only | Reject code reuse and invasive features |
| RyTuneX source | AGPL-3.0 | research only | Reject code reuse; observe architecture only |
| GameHub | GPL-3.0 | research only | No code dependency |
| Heronite | GPL-3.0-only | research only | No code dependency |
| Irori | GPL-3.0-or-later | research only | No code dependency |
| Free Games Claimer | AGPL-3.0-only | none | Reject automated claimant/browser |
| Stoat backend/client/self-host | AGPL-3.0 general | optional independent service | Not a GCC dependency; separate deployment and licensing obligations |
| Spacebar requested meta/community repository | AGPL-3.0 | standalone/research | Not a GCC dependency; separate server repo not substituted |

## GCC dependency additions

SQLite via `rusqlite` is present in the current uncommitted workspace changes for the local DB. Its lockfile resolution and native build were not verified because crates.io DNS is unavailable. No external launcher, voice, recording, optimization or analysis library is approved by this research. Before merge, inspect the complete resolved transitive graph, produce an SPDX/CycloneDX SBOM, verify Windows/Linux native builds, and record the exact toolchain/runtime.
