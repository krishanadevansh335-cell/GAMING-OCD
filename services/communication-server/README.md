# Local communication service

The communication service is a separate Rust process and PostgreSQL database. It does not use or migrate the desktop's SQLite game library.

## Start locally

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

## Verify

```powershell
cargo test -p gcc-communication -p communication-server
curl http://127.0.0.1:47832/v1/health
```

To run the registration/login/profile/logout round-trip test against an isolated PostgreSQL database, set `TEST_DATABASE_URL` to that database and run `cargo test -p communication-server registration_login_profile_and_logout_round_trip`. The test creates and removes one uniquely named user. Without `TEST_DATABASE_URL`, that DB-backed test reports a skip; the other server tests do not require PostgreSQL.

The initial service is for local development. It has no TLS termination, public hosting configuration, email verification, password reset, or account deletion workflow. Keep it bound to loopback; use a TLS reverse proxy and a deliberate deployment security review before making it reachable outside development. The legacy room relay is independent and experimental.
