CREATE TABLE gaming_parties (
    id UUID PRIMARY KEY,
    owner_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE gaming_party_members (
    party_id UUID NOT NULL REFERENCES gaming_parties(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (party_id, user_id)
);
CREATE TABLE party_invitations (
    id UUID PRIMARY KEY,
    party_id UUID NOT NULL REFERENCES gaming_parties(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','accepted','declined','revoked','expired')),
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at TIMESTAMPTZ,
    CHECK (sender_id <> recipient_id)
);
CREATE UNIQUE INDEX party_invite_pending_idx ON party_invitations(party_id, recipient_id) WHERE state='pending';
CREATE INDEX party_invite_recipient_idx ON party_invitations(recipient_id, created_at DESC);
