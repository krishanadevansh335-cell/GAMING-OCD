CREATE TABLE voice_revocations (
    id BIGSERIAL PRIMARY KEY,
    room_id UUID NOT NULL,
    user_id UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE FUNCTION queue_voice_revocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO voice_revocations(room_id, user_id) VALUES (OLD.room_id, OLD.user_id);
    RETURN OLD;
END;
$$;

CREATE TRIGGER voice_permission_removed AFTER DELETE ON voice_room_permissions
FOR EACH ROW EXECUTE FUNCTION queue_voice_revocation();
