# Stoat self-hosted

- Source pin: `stoatchat/self-hosted`, branch `main`, commit `0c740a74062b0d0a082e8977c2e3302ccb2b9251`. Root `LICENSE` is AGPL-3.0.
- README describes Docker Compose deployment of backend, web frontend, file server and metadata/image proxy, Caddy and secrets/config generation. It includes migration and security advisory notices; this is operational software requiring careful backup and upgrade handling.
- Evidence: `compose.yml` defines MongoDB and the application services; `generate_config.sh`, `secrets.env.example`, and `Caddyfile` handle generated configuration, secrets placeholders and routing. README covers migration and deployment operations. The compose bundle does not imply that a local GCC room can safely run the stack in-process. Host requirements and service maintenance are substantial.
- Decision: only optional separately deployed service; not a GCC dependency or MVP requirement. Verify current images, secret handling and voice/TURN configuration before any recommendation.


## Architecture sketch

```mermaid
flowchart LR
  Caddy[Caddy edge] --> Web[Stoat web client]
  Caddy --> API[Backend / gateway]
  API --> DB[(MongoDB)]
  API --> Queue[(Redis / RabbitMQ)]
  API --> Files[File and proxy services]
  API --> Voice[Voice/media service]
```

**Dependencies, tests, and limits:** Docker Compose, configuration scripts, container images, persistent volumes, secrets and network routing. The repo is deployment/configuration infrastructure rather than an application test suite. Availability, backup/restore, upgrade safety and host resource requirements were not measured. Deployment creates ongoing operator and AGPL obligations.
