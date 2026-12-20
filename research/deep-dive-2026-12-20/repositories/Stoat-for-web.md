# Stoat for-web

- Source pin: `stoatchat/for-web`, branch `main`, commit `de28fcdfeaaae77f07fbd40037be8e420480ad79`. Root `LICENSE` is AGPL-3.0; `package.json` defines a pnpm workspace and Solid-based client.
- `Dockerfile` builds monorepo packages including `stoat.js`, LiveKit components, localization and Panda CSS, then a Node static frontend server with runtime environment injection. It consumes the Stoat API/gateway/media service; it is not a self-contained voice binary.
- Evidence: `packages/client/components/rtc/state.tsx` owns client RTC state using `solid-livekit-components`; `VoiceProcessor.ts` uses LiveKit track processing/RNNoise; `vite.config.ts` configures the service worker; `Dockerfile` builds the web packages and serves the client with runtime configuration. Communication voice depends on external media service configuration.
- Decision: no embed or copied interface. If integrating Stoat, document supported client/server API and point users to their independent service.


## Architecture sketch

```mermaid
flowchart LR
  Solid[SolidJS PWA] --> SDK[Stoat client SDK]
  SDK --> API[REST and WebSocket gateway]
  RTC[LiveKit components and voice processor] --> Media[Separate media service]
  SW[Service worker / push] --> Browser[Browser runtime]
  Docker[Build and static server] --> Solid
```

**Dependencies, tests, and limits:** pnpm workspace, Solid, TypeScript, LiveKit client/processor and web build tooling. Client unit/integration/E2E tests exist; not executed. Browser PWA behavior does not establish a native Tauri integration contract. No GCC-specific memory/CPU overhead was measured.
