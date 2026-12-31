# Steam linking and friend invitation links

The Communication Center supports linking an existing GCC account to Steam,
finding linked GCC accounts among accessible Steam friends, and creating
single-use friend links. The launcher remains usable offline.

## Local development

Start PostgreSQL and the communication server as described in
`services/communication-server/README.md`. Set the following variables in the
server environment or its local `.env` file.

- `GCC_PUBLIC_BASE_URL` is the externally reachable origin of the server.
  For local testing use `http://127.0.0.1:47832`.
- `STEAM_WEB_API_KEY` is an optional server-side Steam Web API key. Keep it
  private. Without it, linking works and friend discovery reports unavailable.

The desktop communication URL must point to the same server. Open Communication
Center, select Connect Steam, and complete Steam's browser sign-in. Copy the
confirmation code from the browser into GCC. The separate confirmation step
prevents a forwarded login URL from silently linking another person's account.
Select Find linked friends to request GCC friendship with a match.

Create a 24-hour party invite link and share it manually. The recipient signs into
GCC and pastes the link or code into Communication Center. Links are single-use
and can be revoked by their creator. Accepting establishes a GCC friendship.
Acceptance also adds the recipient to the sender's gaming party. Links do not
install GCC or send Steam messages.

## Remote use

Set `GCC_PUBLIC_BASE_URL` to an HTTPS origin reachable by both users and
configure TLS and WebSocket forwarding at the server. Loopback links only
work on the same computer. Configure rate limiting, request logging redaction,
and operational monitoring at the deployment boundary before public exposure.
Never expose database credentials or the Steam API key to desktop clients.

Steam's friend API can deny access based on privacy or API authorization.
Only linked GCC matches are returned. Users can unlink Steam at any time.
Live Steam authentication and multi-device link redemption require manual
verification with real accounts and a reachable server.
