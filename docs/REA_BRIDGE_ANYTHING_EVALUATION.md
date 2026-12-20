# REA and Bridge Anything Evaluation

## Decision

Use REA and Bridge Anything as optional development-time tools. Do not add either to GAMING-OCD's runtime, Rust workspace, packaged desktop app, or release dependencies. They describe a useful evidence workflow, but GCC already has typed Rust provider boundaries and most candidate integrations have source code, documented interfaces, or existing local-data adapters.

No software was installed or executed during this evaluation.

## Repository and toolchain checks

| Item | Findings | GCC implication |
| --- | --- | --- |
| [REA](https://github.com/morluto/rea) | Public MIT project. Its current package manifest identifies `rea-agents` 7.1.0, a local CLI/MCP server, and Node requirements `^22.23.4 || ^24.22.1 || >=26.12.1`. It carries third-party notices; optional analysis engines such as Ghidra, IDA, Hopper, Frida, and related tooling retain their own licensing and setup requirements. | Good for authorized investigation of behavior that source/docs do not settle. No benefit for routine GCC development or source-available references. |
| [Bridge Anything](https://github.com/duozokker/bridge-anything) | Public MIT skill. Its README describes a seven-step evidence-led method for building a sidecar with REST, MCP, and/or CLI interfaces. The visible repository is very small (two commits in the repository view) and has no visible release history or dedicated `SECURITY.md` in its top-level tree. | Treat the skill as a process guide, not a mature dependency or a security-reviewed bridge generator. Review the exact skill revision and every generated adapter. |
| Antigravity | Current REA install documentation lists `antigravity` as a supported client. Antigravity documents both Agent Skills and MCP, including local `stdio` MCP servers and workspace skill discovery. | The architecture is compatible on paper. That does not prove the setup command, skill discovery, permissions, or MCP startup works in a particular Antigravity installation. |
| This workspace | Local Node reports `v24.14.0`, which is below REA 7.1's declared Node 24 minimum. `agy` was not found on PATH. | Do not run the documented npm setup with this Node version. A compatible Node upgrade and an Antigravity installation would be prerequisites to a local compatibility test. |

REA's current setup guide supports a non-mutating preview using `rea setup --client antigravity --dry-run`; the actual setup can write user-level agent configuration. Review the preview and the files it proposes before approving any setup. Bridge Anything's README also uses package-runner installation commands. Those commands fetch and execute tooling, so inspect and pin the exact package/revision first.

Bridge Anything's own rules are appropriately restrictive: establish authorization and vendor options, work from a test copy/snapshot, prefer vendor APIs and exports, use read-only access where possible, and stop if access would require bypassing a licence check, encryption, DRM, or another access control. Keep personal data out of fixtures and logs. Apply those boundaries to every GCC investigation.

## GCC opportunities

| Area | Fit | Evidence-led approach |
| --- | --- | --- |
| Heronite and Irori | Low | Their public source is available and the existing GCC research already records workspace/provider structure. Read source and documented contracts directly. Use REA only if a specific behavior remains unclear in an authorized built artifact. Do not build a sidecar around their internals. |
| Steam and Epic library import | Low to medium | GCC already has provider-scoped discovery and launch adapters. Prefer documented manifests, supported CLI/API, and stable local exports. If a local format is undocumented, REA can help map a licensed test installation; any resulting read-only parser belongs behind the GCC provider trait and needs fixtures across client versions. Do not extract credentials or bypass store authentication. |
| Heroic | Low | GCC already has Heroic-managed Epic/GOG discovery. Prefer Heroic's supported CLI/export or documented local state, then keep a typed provider adapter in `gcc-library`. Bridge Anything is only relevant if a supported path is missing and a reproducible, read-only data source is proven. |
| Playnite | Low | Prefer Playnite's published extension/API or import formats and map them into GCC's provider IDs. Since Playnite source is available, source inspection is more direct than reverse engineering. Avoid a permanent sidecar unless a supported boundary requires one. |
| OBS | Very low | GCC's streaming integration should use OBS's supported `obs-websocket` interface with its configured authentication. That already is the clean integration boundary; a generated data bridge would duplicate it. Do not inspect or reuse `libobs` internals for this task. |
| Voxpery / Stoat / GCC communication | Low for this milestone | These are service/protocol integrations, not local legacy data import. Bridge Anything's REST/MCP/CLI sidecar pattern does not solve real-time voice or media transport. Continue with explicit supported APIs and authenticated service adapters; no scope expansion in Communication Milestone 1. |
| Read-only performance telemetry | Medium, only for a concrete gap | First use documented CLI, IPC, export, or telemetry APIs. If a permitted local utility has no usable interface, REA can establish observed fields and version behavior; a small read-only adapter can then feed a versioned GCC telemetry contract. Do not add undocumented writes, kernel hooks, anti-cheat interaction, or elevated operations as part of this workflow. |

## Recommended workflow

1. Name one exact integration question and check the vendor's API, SDK, CLI, export, and licensing first.
2. If REA is needed, use a licensed test copy or snapshot. Record target version, REA version, provider/tool version, evidence, and unknowns. Do not inspect live user data or secrets.
3. Review the proposed REA client configuration with its dry-run mode before allowing setup to edit agent files. Pin the tool version and inspect package contents, dependency/license notices, and relevant security guidance before executing it.
4. Use Bridge Anything only when a real supported interface is absent and the source data is permissioned. Keep the evidence map, unknowns, and data-protection notes with the adapter work.
5. Implement only the required adapter inside the existing GCC Rust boundary (`gcc-library`, `gcc-telemetry`, or a clearly scoped service client). Keep network/database/CLI credentials outside UI state, validate input, default reads to least privilege, and test against anonymized fixtures.
6. Review generated code manually and run provider contract, failure-isolation, and version-fixture tests. Do not ship REA, Bridge Anything, their MCP servers, or external analysis tools with GCC.

## Limitations

- Antigravity support is documented by both ecosystems' underlying formats/client integration, but no install or live MCP test was run here. The current local Node version is incompatible with REA 7.1's declared minimum.
- Bridge Anything is a young, small repository. Its MIT license does not certify its skill instructions, generated code, dependencies, or any target application's access paths as secure or lawful.
- MIT licensing applies to the authored REA/Bridge Anything repositories; REA's bundled third-party materials and optional external analysis products keep their own terms.
- REA evidence is not proof of permission, API stability, cross-version compatibility, or correctness. Every proposed adapter still needs target-specific review and tests.
- This is an integration opportunity assessment only. It does not change Communication Milestone 1 or authorize DRM, anti-cheat, authentication, access-control, or OS-protection bypass.

## Sources

- [REA repository and README](https://github.com/morluto/rea)
- [REA package manifest](https://raw.githubusercontent.com/morluto/rea/main/package.json)
- [REA installation guide: supported clients and setup](https://github.com/morluto/rea/blob/main/docs/getting-started/installation.md)
- [Bridge Anything repository, README, and MIT license](https://github.com/duozokker/bridge-anything)
- [Bridge Anything skill instructions](https://raw.githubusercontent.com/duozokker/bridge-anything/main/skills/bridge-anything/SKILL.md)
- [Antigravity MCP documentation](https://antigravity.google/docs/mcp/)
- [Antigravity skills and MCP guidance](https://antigravity.google/docs/learn/extending-antigravity/)
