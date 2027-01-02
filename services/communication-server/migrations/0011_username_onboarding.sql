ALTER TABLE users
    ADD COLUMN username_chosen BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE users
SET username_chosen = FALSE
WHERE username LIKE 'google\_%' ESCAPE '\';
