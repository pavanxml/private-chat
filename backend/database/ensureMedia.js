async function ensureMedia(client) {
  await client.query(`
    ALTER TABLE messages
      ADD COLUMN IF NOT EXISTS file_url TEXT,
      ADD COLUMN IF NOT EXISTS file_name TEXT,
      ADD COLUMN IF NOT EXISTS file_size INTEGER,
      ADD COLUMN IF NOT EXISTS sender_session_id CHAR(64),
      ADD COLUMN IF NOT EXISTS mentions JSONB,
      ADD COLUMN IF NOT EXISTS reply_to_id BIGINT REFERENCES messages(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
    CREATE INDEX IF NOT EXISTS messages_reply_to_idx ON messages(reply_to_id) WHERE reply_to_id IS NOT NULL;
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'messages'::regclass AND conname = 'messages_media_type_check'
      ) THEN
        ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_message_type_check;
        ALTER TABLE messages ADD CONSTRAINT messages_media_type_check
          CHECK (message_type IN ('text', 'system', 'image', 'file', 'voice'));
      END IF;
    END;
    $$;
    CREATE TABLE IF NOT EXISTS voice_notes (
      message_id BIGINT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
      mime_type VARCHAR(32) NOT NULL,
      audio BYTEA NOT NULL
    );
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      room_id INTEGER NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
      credential_id INTEGER NOT NULL REFERENCES temporary_credentials(id) ON DELETE CASCADE,
      session_id CHAR(64) NOT NULL,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS push_subscriptions_room ON push_subscriptions(room_id);
  `);
}

module.exports = ensureMedia;
