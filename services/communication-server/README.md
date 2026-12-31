# Local communication service

The communication service is a separate Rust process and PostgreSQL database. It does not use or migrate the desktop's SQLite game library.

## Start locally

On Windows, `pnpm communication:dev` initializes a loopback-only PostgreSQL development instance and starts the service. This opt-in command downloads a pinned portable PostgreSQL 16 runtime if needed. Development data and the Windows-protected database password are stored under `%LOCALAPPDATA%\Gaming-OCD\communication-dev`. Subsequent `pnpm tauri:dev` runs start the service automatically when the portable runtime is available. This setup is for local development. Packaged clients need a separately hosted communication service.

Alternatively use Docker or an existing PostgreSQL server as described below.

1. Copy `.env.example` to `.env` in the repository root and adjust values if needed. Defaults bind API and PostgreSQL to loopback only.
2. Start PostgreSQL: `docker compose -f services/communication-server/docker-compose.yml up -d`
3. From the repository root, run `cargo run -p communication-server`.

PowerShell:

```powershell
$env:DATABASE_URL = 'postgres://gcc:gcc_local_dev@127.0.0.1:54329/gcc_communication'
$env:GCC_COMMUNICATION_BIND = '127.0.0.1:47832'
cargo run -p communication-server
```

SQL migrations are embedded from `services/communication-server/migrations/` and run at server startup. The desktop defaults to `http://127.0.0.1:47832`. Set `GCC_COMMUNICATION_URL` before launching the desktop to use another endpoint.

## Communities and messaging

Migration `0003_communities_messaging.sql` adds private communities, membership and roles, text channels/categories, channel permission overrides, expiring/revocable invite codes, friendships and blocks, direct/group conversations, persistent messages, replies, reactions, read markers, moderation reports, notifications, and notification preferences. The authenticated REST routes are mounted at `/v1`; authenticated WebSocket social events use `/v1/events`. The desktop Communication Center calls these routes through Tauri IPC so the session token stays in the desktop process.

The server checks membership, roles, channel permissions, and direct-message membership on every protected operation. Blocking either side prevents access to their direct conversation and filters its realtime events. The experimental legacy room relay remains separate.

## Verify

```powershell
cargo test -p gcc-communication -p communication-server
curl http://127.0.0.1:47832/v1/health
```

Database integration tests are ignored by default. Set `TEST_DATABASE_URL` to an isolated PostgreSQL database and run all of them with

```powershell
$env:TEST_DATABASE_URL = 'postgres://gcc:gcc_local_dev@127.0.0.1:54329/gcc_communication'
cargo test -p communication-server -- --ignored
```

These tests cover account sessions, two-client messaging, party invitations,
single-use links, and account-scoped Steam confirmation. The Steam test seeds
a verified callback result and does not contact Steam. Live OpenID and friend
API verification still require a real Steam account and server configuration.
The Communication PostgreSQL GitHub Actions workflow runs the same tests
against an isolated PostgreSQL service.

The two-client community/WebSocket integration test also needs an isolated PostgreSQL database:

```powershell
$env:TEST_DATABASE_URL = 'postgres://gcc:gcc_local_dev@127.0.0.1:54329/gcc_communication'
cargo test -p communication-server two_authenticated_clients_receive_persisted_community_messages -- --ignored
```

Both database integration tests migrate the configured test database and create temporary users. Use a disposable database, not a production database. The tests are ignored by the normal test run because they require a database and remove their own test users.

The initial service is for local development. It has no TLS termination, public hosting configuration, email verification, password reset, account deletion, federation, durable event outbox, cross-instance WebSocket fanout, or rate limiting. Moderation is community-scoped; platform-wide moderation and reporting for private direct conversations are not included. Keep it bound to loopback; use a TLS reverse proxy and a deliberate deployment security review before making it reachable outside development. The legacy room relay is independent and experimental.

## Voice soundboard

Migration `0006_soundboard.sql` stores the audio and metadata in PostgreSQL. Each
squad can store 100 sounds, each up to 500,000 bytes and 10 seconds. The server
decodes uploads to check format and duration and deduplicates by SHA-256 within
the squad. MP3, PCM WAV and Ogg Vorbis are supported by the bundled decoder.
The uploader and squad owner can edit or delete sounds.

Set `VOICE_SERVICE_URL` on the communication server to the HTTPS voice-service
base URL. Both services must have the same `VOICE_REVOCATION_SECRET` of at least
32 characters. For local development the voice service may use
`http://127.0.0.1:8798`. The voice service checks LiveKit's actual participants
for each soundboard request. If it is unavailable, access fails closed.
The Render blueprint includes the voice URL and shared secret group. Deploy
both updated services together after reviewing the configuration. The desktop
must also be updated. Real-time fanout currently assumes one communication
server instance.

Back up the whole database with PostgreSQL's `pg_dump -Fc` using a securely
configured connection, for example `pg_dump -Fc -f soundboard-backup.dump`.
The dump includes audio bytes, metadata and preferences. Store backups
encrypted with restricted access. Restore to a separate database with
`pg_restore -d <database> soundboard-backup.dump` and verify sounds before
switching services. Monitor database capacity and retain tested backups.
