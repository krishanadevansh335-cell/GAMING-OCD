# Heroic Games Launcher

- Source pin: `Heroic-Games-Launcher/HeroicGamesLauncher`, branch `main`, commit `4bdc9e8b70965ec25d7d82751ae40c76d5d155ed`. License file `COPYING` is GPL-3.0.
- README says Epic via Legendary, GOG via gogdl and Amazon via Nile. `.github/copilot-instructions.md` documents `src/backend`, `src/preload`, `src/frontend`, `src/common` with typed IPC wrappers. Store backends are runner-oriented, keeping platform-specific tools behind a normalized API.
- Flow evidence: `src/preload/ipc.ts` supplies typed IPC invokers/listeners, `src/preload/api/library.ts` exposes library calls, backend handlers and store runners live under `src/backend`. `package.json`, `electron.vite.config.ts`, and `.github` instructions describe Electron/TypeScript/React workspace. E2E examples include `e2e/settings.spec.ts` and `e2e/download_queue_reorder.spec.ts`.
- Flow: UI action -> typed IPC bridge -> backend runner/store adapter -> external CLI/runtime -> result/event to frontend. The app uses Legendary, gogdl and Nile as runner tools per README; credentials/runner state remain owned by Heroic.
- GCC decision: read local installed metadata and delegate launches through registered Heroic protocol or supported CLI; never bypass DRM/anti-cheat and never store Heroic credentials. Do not copy GPL frontend/backend.
- Limits: IPC here is Electron-specific, not a Tauri contract. GCC must only use documented/installed interfaces and must report missing clients/runtime as unavailable.


## Architecture sketch

```mermaid
flowchart LR
  React[React frontend] --> Preload[Typed preload IPC]
  Preload --> Main[Electron backend]
  Main --> Runner[Store runner adapters]
  Runner --> Tools[Legendary / gogdl / Nile / installed client]
  Runner --> Events[Progress and result events]
  Events --> React
```

**Dependencies, tests, and limits:** Electron, TypeScript, React and external store tools are direct architectural dependencies. Unit and E2E tests exist in `src/**/__tests__`, `e2e/`, and package scripts. This study did not install dependencies or run tests. Store API terms, authentication and runner versions are maintained by Heroic and must not be inferred from GCC's own integration.
