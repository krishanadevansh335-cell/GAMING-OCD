# Authenticated party voice

The communication server issues five-minute LiveKit tokens to authenticated
members of a gaming party. Each token is scoped to that party, identifies the
GCC user, and permits microphone publishing and subscription. Screen sharing,
camera and data publishing are excluded.

## Configuration

Configure LiveKit with a server API key and a secret of at least 32 characters.
Set `LIVEKIT_URL`, `LIVEKIT_API_KEY` and `LIVEKIT_API_SECRET` on the GCC
communication server. Use `wss://` for remote connections. Plain `ws://` is
accepted only for loopback development. Never include the secret in the desktop
application or commit it to Git.

The legacy local voice relay remains separate. This endpoint does not connect
the desktop to LiveKit yet.

## API

- `GET /v1/parties` lists parties the signed-in user belongs to.
- `POST /v1/parties/{id}/voice-token` checks current membership and returns
  `server_url`, `token` and `expires_in_seconds`. Send the GCC bearer
  session in the authorization header.

Tokens are short-lived bearer credentials. Do not log them. Expiry limits
initial token use; it does not disconnect an already connected participant.
Immediate removal of active participants and token revocation require LiveKit
room administration integration before implementing kicks or bans.

Live verification requires PostgreSQL, a configured LiveKit server and two
GCC accounts. PostgreSQL integration tests use `TEST_DATABASE_URL`.
