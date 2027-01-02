# Hosting plan for NEEL

Nothing here deploys or purchases services. Obtain approval before provisioning resources or enabling billing.

## Recommended layout

Use LiveKit Cloud for media. Host the Rust communication API, Node voice token service and PostgreSQL together in one region. Render supports Docker web services and managed Postgres. Railway is another option. Friends install the desktop app; they do not run a local server.

The desktop connects to the communication API for shared accounts and squads and to the voice service for room tokens. Every installed desktop uses the same hosted communication API and private PostgreSQL database, so account profiles and social data are available across PCs. The voice service validates sessions and permissions with the communication API. LiveKit Cloud carries voice and screen media directly. PostgreSQL remains private.

## Hosting choices and cost

- [Render pricing](https://render.com/pricing) and [free service limitations](https://render.com/docs/free) describe free testing tiers, sleeping services and database limits. Free services are unsuitable for production. Render gives an example of $7 web compute plus $6 Postgres compute monthly, with storage and other charges additional. Two paid web services would cost more.
- [Railway pricing](https://railway.com/pricing) lists a free allowance with service limits and a Hobby plan with a $5 monthly minimum and included usage credits. Actual usage can exceed that amount.
- [LiveKit pricing](https://livekit.com/pricing) lists a $0 Build plan and paid plans. WebRTC participant time and outgoing data are metered. A two-person 60-minute call uses 120 participant-minutes. Screen sharing increases outbound data. Check [LiveKit quotas](https://docs.livekit.io/deploy/admin/quotas-and-limits/) and the dashboard before enabling paid usage.

Prices and allowances can change. Estimate costs from actual participant counts, duration, bitrate and storage before approving a paid plan.

## Build and configure after approval

1. Create a private PostgreSQL database and a backup policy. Use the provider's encrypted connection string where supported. The communication service runs SQLx migrations at startup; test migrations against a disposable database first. Keep the desktop connected to the hosted communication service rather than configuring each player's computer with a database connection.
2. Build `infrastructure/online/Communication.Dockerfile` with the repository root as the Docker context. Set `DATABASE_URL` and a randomly generated `VOICE_REVOCATION_SECRET` of at least 32 characters. The platform supplies `PORT`. Expose HTTPS and WebSocket upgrades for the communication service. Health endpoint is `/v1/health`.
3. Build `infrastructure/online/Voice.Dockerfile` with the same context. Set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `COMMUNICATION_URL` and the same `VOICE_REVOCATION_SECRET` in the host's secret manager. Use the communication service's HTTPS base URL. Set `VOICE_BIND_HOST=0.0.0.0` and allow the platform to supply `PORT`. Health endpoint is `/health`.
4. Keep `VOICE_ALLOWED_ORIGINS` empty for the native desktop client. If adding a browser client, explicitly list its exact HTTPS origins. The Rust API does not enable browser CORS. Never use wildcard CORS with credentials. Native requests without an Origin header still require authentication.
5. Configure edge rate limits for registration, login, token and presence routes and WebSocket connections. The Node IP limiter sees the hosting proxy address, so set `VOICE_IP_REQUESTS_PER_MINUTE` for shared traffic and enforce per-client limits at the trusted edge. The Rust API also limits authentication attempts per identifier. Monitor 429s and revocation worker errors. Start with one voice service replica.
6. Set `VITE_VOICE_MODE=online`, `GCC_COMMUNICATION_URL` and `GCC_VOICE_SERVICE_URL` to the public HTTPS base URLs when building NEEL. These URLs are public configuration. Never put LiveKit secrets in `VITE_` variables, the desktop binary, logs, or Git. The Tauri CSP permits LiveKit Cloud HTTPS and WSS; native requests to the configured service are made in Rust.
7. Test with two accounts on different networks. Verify unauthorized requests fail, room removal disconnects a participant, stale tokens cannot rejoin, and the revocation queue drains. Test voice, screen audio, reconnects and push-to-talk. Review usage and set budget alerts before inviting more users.

The permission deletion trigger creates durable revocation events. The voice service retries LiveKit Cloud participant removal and token revocation before acknowledging events. See [LiveKit participant removal](https://docs.livekit.io/intro/basics/rooms-participants-tracks/participants/). Revocation is asynchronous, so allow for the polling interval and outages. Alert on worker failures and a growing queue. Account disable and session logout block new tokens but do not immediately evict an already connected participant; add an operational policy for emergency account suspension before a broad launch.

The existing local-only token service must never be publicly exposed. The example environment files contain placeholders. Docker builds and actual provider configuration require verification in the hosting environment.
