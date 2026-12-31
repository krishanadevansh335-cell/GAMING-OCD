CREATE TABLE soundboard_sounds (
    id UUID PRIMARY KEY,
    squad_id UUID NOT NULL REFERENCES squads(id) ON DELETE CASCADE,
    uploader_id UUID NOT NULL REFERENCES users(id),
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 64),
    emoji TEXT NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
    category TEXT NOT NULL CHECK (char_length(category) BETWEEN 1 AND 32),
    content_hash BYTEA NOT NULL,
    mime TEXT NOT NULL CHECK (mime IN ('audio/mpeg','audio/wav','audio/ogg')),
    duration_ms INTEGER NOT NULL CHECK (duration_ms BETWEEN 1 AND 10000),
    audio BYTEA NOT NULL CHECK (octet_length(audio) BETWEEN 1 AND 500000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE(squad_id, content_hash)
);
CREATE INDEX soundboard_squad_idx ON soundboard_sounds(squad_id, created_at, id);
CREATE TABLE soundboard_preferences (
    sound_id UUID NOT NULL REFERENCES soundboard_sounds(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    favorite BOOLEAN NOT NULL DEFAULT false,
    played_at TIMESTAMPTZ,
    PRIMARY KEY(sound_id, user_id)
);
CREATE TABLE soundboard_cooldowns (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    played_at TIMESTAMPTZ NOT NULL
);
