-- ============================================================
-- Private Chat — PostgreSQL Schema
-- ============================================================
-- Run with: psql -U <user> -d <database> -f schema.sql
-- ============================================================

-- ------------------------------------------------------------
-- ADMIN — exactly one row is expected in normal operation
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admins (
    id              SERIAL PRIMARY KEY,
    username        VARCHAR(64)  NOT NULL UNIQUE,
    password_hash   TEXT         NOT NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- ------------------------------------------------------------
-- CHAT ROOMS
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS chat_rooms (
    id              SERIAL PRIMARY KEY,
    room_code       VARCHAR(16)  NOT NULL UNIQUE,       -- e.g. ABCD123
    name            VARCHAR(128) NOT NULL,
    status          VARCHAR(16)  NOT NULL DEFAULT 'open' -- open | closed
                        CHECK (status IN ('open', 'closed')),
    created_by      INTEGER      REFERENCES admins(id) ON DELETE SET NULL,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    closed_at       TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_chat_rooms_room_code ON chat_rooms(room_code);
CREATE INDEX IF NOT EXISTS idx_chat_rooms_status ON chat_rooms(status);

-- ------------------------------------------------------------
-- TEMPORARY CREDENTIALS — password-protected room invites
-- Multiple concurrent users can share one credential set.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS temporary_credentials (
    id              SERIAL PRIMARY KEY,
    room_id         INTEGER      NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
    username        VARCHAR(64),                       -- populated for legacy username-based logins
    password_hash   TEXT         NOT NULL,
    expires_at      TIMESTAMPTZ,                          -- NULL = no expiry
    is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (room_id, username)
);

CREATE INDEX IF NOT EXISTS idx_temp_creds_room_id ON temporary_credentials(room_id);

-- ------------------------------------------------------------
-- MESSAGES
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS messages (
    id              BIGSERIAL PRIMARY KEY,
    room_id         INTEGER      NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
    sender_name     VARCHAR(64)  NOT NULL,
    socket_id       VARCHAR(64),
    sender_session_id CHAR(64),
    content         TEXT         NOT NULL,
    message_type    VARCHAR(16)  NOT NULL DEFAULT 'text'  -- text | system
                        CHECK (message_type IN ('text', 'system')),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    edited_at       TIMESTAMPTZ,
    deleted_at      TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_messages_room_id ON messages(room_id);
CREATE INDEX IF NOT EXISTS idx_messages_created_at ON messages(created_at);

-- ------------------------------------------------------------
-- ACTIVE USERS — currently-connected sockets per room (presence)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS active_users (
    id              SERIAL PRIMARY KEY,
    room_id         INTEGER      NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
    display_name    VARCHAR(64)  NOT NULL,
    socket_id       VARCHAR(64)  NOT NULL UNIQUE,
    joined_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_active_users_room_id ON active_users(room_id);

-- ------------------------------------------------------------
-- SETTINGS — simple key/value store for admin-configurable options
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS settings (
    key             VARCHAR(64) PRIMARY KEY,
    value           TEXT NOT NULL,
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO settings (key, value) VALUES
    ('max_rooms', '100'),
    ('default_credential_expiry_hours', '24')
ON CONFLICT (key) DO NOTHING;

-- ------------------------------------------------------------
-- Trigger: keep admins.updated_at fresh
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgrelid = 'admins'::regclass AND tgname = 'trg_admins_updated_at'
    ) THEN
        CREATE TRIGGER trg_admins_updated_at
        BEFORE UPDATE ON admins
        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
    END IF;
END;
$$;
