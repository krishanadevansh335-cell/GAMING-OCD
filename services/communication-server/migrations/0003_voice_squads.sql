CREATE TABLE squads (
    id UUID PRIMARY KEY,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 64),
    owner_id UUID NOT NULL REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE squad_members (
    squad_id UUID NOT NULL REFERENCES squads(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (squad_id, user_id)
);
CREATE TABLE voice_rooms (
    id UUID PRIMARY KEY,
    squad_id UUID NOT NULL REFERENCES squads(id) ON DELETE CASCADE,
    name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 64),
    UNIQUE (id, squad_id)
);
CREATE TABLE voice_room_permissions (
    room_id UUID NOT NULL,
    squad_id UUID NOT NULL,
    user_id UUID NOT NULL,
    PRIMARY KEY (room_id, user_id),
    FOREIGN KEY (room_id, squad_id) REFERENCES voice_rooms(id, squad_id) ON DELETE CASCADE,
    FOREIGN KEY (squad_id, user_id) REFERENCES squad_members(squad_id, user_id) ON DELETE CASCADE
);
CREATE INDEX voice_rooms_squad_idx ON voice_rooms(squad_id);
CREATE INDEX squad_members_user_idx ON squad_members(user_id);
