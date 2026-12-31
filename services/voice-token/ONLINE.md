# Online voice service

The online service issues LiveKit Cloud tokens only after the communication server validates the login session and room permission. The existing `start` development service remains local-only. Never expose it publicly.

## Configuration

Run the communication server with a PostgreSQL `DATABASE_URL`. It applies the embedded migrations on startup. Set `GCC_COMMUNICATION_BIND` to the private listener address if needed. Keep the database private.

Configure the online token service using server-side environment variables or an untracked `services/voice-token/.env` for local testing.

```dotenv
LIVEKIT_URL=wss://your-project.livekit.cloud
LIVEKIT_API_KEY=your-server-key
LIVEKIT_API_SECRET=your-server-secret
COMMUNICATION_URL=http://127.0.0.1:47832
VOICE_PORT=8798
VOICE_ALLOWED_ORIGINS=https://your-approved-frontend.example
```

Keep secrets in your hosting provider's secret manager. Never put them in the desktop app or commit them. `VOICE_ALLOWED_ORIGINS` is a comma-separated list of exact browser origins. The Node service binds to loopback; use an HTTPS reverse proxy for public access. Route the communication API through HTTPS as well. Apply proxy rate limits to login, registration and token endpoints, enforce request size/time limits, and configure trusted client IP handling at the proxy. The built-in limiter is process-local and sees the proxy address, so configure limits accordingly for multiple users or replicas.

For local server development, start PostgreSQL, set `DATABASE_URL`, then run `cargo run -p communication-server` from the repository root. Set the online variables and run `pnpm --dir services/voice-token start:online` in another terminal. No deployment is performed by these commands.

## API

Use `Authorization: Bearer <session token>` from the communication server's registration or login endpoint.

- `GET /v1/squads` and `POST /v1/squads` list or create squads. Creation accepts `{"name":"Squad"}` and creates a default room.
- `POST` or `DELETE /v1/squads/{squad}/members/{username}` changes membership, owner only.
- `POST /v1/squads/{squad}/rooms` creates a room, owner only.
- `POST` or `DELETE /v1/squads/{squad}/rooms/{room}/members/{username}` grants or revokes room access, owner only.
- `GET /rooms` on the online voice service returns authorized rooms and current LiveKit participants.
- `POST /token` on the online voice service accepts `{"roomId":"<uuid>"}` and returns the Cloud URL and a five-minute room-scoped token.

The database is authoritative for new token issuance. Room permission deletions queue LiveKit Cloud removal and token revocation when `VOICE_REVOCATION_SECRET` is configured on both services. The worker retries asynchronously. See [the hosting plan](../../infrastructure/online/README.md) for deployment checks and limitations.

Run `node --test services/voice-token/test/online.test.js` and `cargo test -p communication-server`. The ignored database integration tests require a dedicated disposable PostgreSQL database via `TEST_DATABASE_URL`; run them with `cargo test -p communication-server -- --ignored`. Never point this at production.
