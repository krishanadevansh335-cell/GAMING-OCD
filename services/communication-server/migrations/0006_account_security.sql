ALTER TABLE sessions ADD COLUMN id UUID NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX sessions_public_id_idx ON sessions(id);
CREATE TABLE security_rate_limits (
    bucket TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL,
    resets_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX security_rate_limits_expiry_idx ON security_rate_limits(resets_at);
CREATE TABLE privacy_settings (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    share_presence BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE steam_openid_nonces (
    nonce_hash TEXT PRIMARY KEY,
    expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX steam_openid_nonces_expiry_idx ON steam_openid_nonces(expires_at);
