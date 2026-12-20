# Communication engine design

## Options

| Option | Complexity / footprint | License / security | Decision |
|---|---|---|---|
| Separately deployed Stoat | High operational requirement: API, gateway, database/cache, files, proxies, voice/media | AGPL server/client; auth, TLS, patching, moderation and uptime become service-owner duties | Best feature-complete option only if user wants a separately hosted community service |
| Separately deployed Spacebar | High; broader Discord-compatible service ecosystem | AGPL; requested `spacebarchat/spacebarchat` source pin is the meta/community repo, not the server | Reject as GCC-integrated dependency; not needed for private game rooms |
| Extend GCC peer-room prototype | Lower initial footprint, but signaling/TURN/auth/abuse controls are missing | GCC must own privacy, identity, relay security and media permissions | Keep as optional small invite room only after explicit security design |

Recommendation: extend GCC's existing implementation only as a private opt-in prototype after security remediation; for a public/reliable room feature, prefer a separately deployed vetted media service with documented API and scoped credentials. Stoat has the most complete reference, but AGPL obligations plus API, gateway, storage, voice, deployment and moderation operations make it too heavy to adopt as a GCC runtime dependency. Do not embed Stoat or Spacebar into the Tauri process.

## Existing GCC prototype review

Current working-tree `apps/desktop/src/services/roomClient.ts` uses browser `RTCPeerConnection`, a public Google STUN server and one-second polling. `apps/desktop/src-tauri/src/commands/rooms.rs` hosts an unauthenticated Axum signaling endpoint on `0.0.0.0:47831`, accepts plain HTTP, and authorizes signal writes only by room/peer identifiers embedded in client requests. Invite codes encode endpoint and room ID but have no secret capability, expiry or signature. A network peer can attempt arbitrary room joins/signals; screen sharing is `getDisplayMedia`, and microphone capture depends on WebView permissions. This is a prototype, not a production-secure communication backend.

Before exposing it beyond trusted LAN testing: add authenticated, short-lived join capability tokens; TLS or a secure tunnel; origin/request limits; opaque participant authorization; input size and rate limits; relay lifecycle/cleanup; privacy UI; TURN service and expiring credentials; block/report/moderation policy; reconnect logic; abuse tests; and a documented threat model. Steam friend lookup also needs a secret-safe API-key design and rate-limit handling. These findings are based on current uncommitted source, not the baseline commit.
