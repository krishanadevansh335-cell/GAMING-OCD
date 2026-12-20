# Stoat backend (`stoatchat/stoatchat`)

- Source pin: `stoatchat/stoatchat`, branch `main`, commit `442669ac82d2e661c1c19611c4441575836be29b`. Root `LICENSE` is AGPL-3.0 with explicit crate-level LICENSE exceptions.
- README maps Rust crates: core config/database/files/models/permissions/presence/result/coalesced; `delta` REST API; `bonfire` WebSocket events; January/Gifbox/Autumn services; cleanup and push daemons. It documents MongoDB, Redis, RabbitMQ, MinIO/S3 and observability dependencies; MSRV is Rust 1.86.
- Flow evidence: `crates/bonfire/src/websocket.rs` owns websocket session/authentication flow and calls presence session helpers; `crates/bonfire/src/events/impl.rs` builds event behavior around permission/database state; `crates/daemons/voice-ingress/src/main.rs` is a voice ingress daemon. `Cargo.toml` explicitly separates `delta`, `bonfire`, core, services, daemons and telemetry. The root `compose.yml` and README enumerate external infrastructure. This is much heavier than a local game-room feature.
- Decision: independent service only; not embedded, not copied; source/feature/license and operational security review required before endorsement.


## Architecture sketch

```mermaid
flowchart LR
  REST[Delta REST API] --> Core[Shared models, auth and permissions]
  WS[Bonfire WebSocket] --> Core
  Core --> DB[(MongoDB)]
  Core --> Queue[(Redis / RabbitMQ)]
  Core --> Files[Autumn / file storage]
  Voice[Voice ingress / LiveKit] --> Queue
  Daemons[Cleanup and push daemons] --> Queue
```

**Dependencies, tests, and limits:** Rust workspace plus MongoDB, Redis, RabbitMQ, object storage, reverse proxy and voice/media infrastructure as configured. Tests exist across crates, but were not run. Deployment and multi-service costs are substantial; no GCC-scale resource profile or uptime/security review was performed. AGPL-3.0 applies except crates with their own license.
