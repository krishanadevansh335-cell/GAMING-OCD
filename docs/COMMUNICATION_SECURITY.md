# Communication security

The server limits login and registration attempts by connection IP, login
attempts by normalized account identifier, and invitation and Steam linking
requests by authenticated account. Limits are stored in PostgreSQL and shared
between server instances. Expired buckets are cleaned periodically.

The server deliberately ignores forwarded IP headers. Behind a reverse proxy,
all clients may share the proxy's IP bucket. Configure a trusted proxy
integration and edge rate limits before public deployment.

Account security in the Communication Center lists active sessions and lets
users revoke other sessions. Revoked WebSockets are closed on the next event
or periodic session check. The current session can be ended using Sign out.
Users can also hide their online presence from GCC friends.

Steam OpenID callbacks require a fresh, single-use nonce and a matching
short-lived link request. The server verifies assertions with Steam before
displaying a separate confirmation code. Secrets and query strings are excluded
from HTTP request spans.

Security events record login results, logout, session revocation and privacy
changes. Audit write failures are logged. Production deployment still needs
TLS, operational monitoring, retention policies and a security review.

Run PostgreSQL integration tests with
`cargo test -p communication-server -- --ignored` after setting
`TEST_DATABASE_URL` to a disposable database.
