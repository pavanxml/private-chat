const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const ensureMedia = require('./ensureMedia');

const INITIALIZE_LOCK = 601349201;
const ADMIN_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

async function initializeDatabase(pool, bootstrapAdminHash) {
  if (bootstrapAdminHash && !ADMIN_HASH.test(bootstrapAdminHash)) {
    throw new Error('BOOTSTRAP_ADMIN_HASH must contain a bcrypt password hash.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [INITIALIZE_LOCK]);
    const { rows: [state] } = await client.query(`
      SELECT (
        to_regclass('admins') IS NOT NULL
        AND to_regclass('chat_rooms') IS NOT NULL
        AND to_regclass('temporary_credentials') IS NOT NULL
        AND to_regclass('messages') IS NOT NULL
        AND to_regclass('active_users') IS NOT NULL
        AND to_regclass('settings') IS NOT NULL
      ) AS base_ready, (
        to_regclass('voice_notes') IS NOT NULL
        AND to_regclass('push_subscriptions') IS NOT NULL
        AND (
          SELECT count(*) FROM pg_attribute
          WHERE attrelid = to_regclass('messages') AND NOT attisdropped
            AND attname IN ('sender_session_id', 'edited_at', 'deleted_at', 'mentions', 'reply_to_id')
        ) = 5
        AND EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = to_regclass('messages') AND conname = 'messages_media_type_check'
        )
      ) AS media_ready,
      to_regclass('idx_chat_rooms_phone_owner') IS NOT NULL AS phone_rooms_ready,
      to_regclass('room_deletion_requests') IS NOT NULL AS room_deletion_requests_ready,
      to_regclass('idx_room_deletion_requests_phone_key') IS NOT NULL AS deletion_request_phone_key_ready,
      EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = to_regclass('room_owner_accounts') AND attname = 'auth_id' AND NOT attisdropped
      ) AS owner_auth_id_ready,
      to_regclass('room_owner_accounts') IS NOT NULL AS owner_accounts_ready,
      to_regclass('idx_room_owner_chat_access') IS NOT NULL AS owner_chat_access_ready,
      to_regclass('room_guest_profiles') IS NOT NULL AS room_guest_profiles_ready,
      EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = to_regclass('temporary_credentials') AND attname = 'username' AND attnotnull
      ) AS legacy_invite_username_required
    `);
    if (!state.base_ready) {
      const schema = await fs.readFile(path.join(__dirname, 'schema.sql'), 'utf8');
      await client.query(schema);
    }
    if (!state.media_ready) await ensureMedia(client);
    if (state.legacy_invite_username_required) {
      await client.query('ALTER TABLE temporary_credentials ALTER COLUMN username DROP NOT NULL');
    }
    if (!state.phone_rooms_ready) {
      await client.query(`
        ALTER TABLE chat_rooms ADD COLUMN IF NOT EXISTS owner_phone_key CHAR(64);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_rooms_phone_owner
          ON chat_rooms(owner_phone_key) WHERE owner_phone_key IS NOT NULL;
      `);
    }
    if (!state.owner_accounts_ready) {
      await client.query(`
        CREATE TABLE IF NOT EXISTS room_owner_accounts (
          owner_phone_key CHAR(64) PRIMARY KEY,
          access_code_hash TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await client.query(
        "INSERT INTO settings (key, value) VALUES ('room_owner_code_secret', $1) ON CONFLICT (key) DO NOTHING",
        [process.env.PHONE_OWNER_SECRET?.length >= 32 ? process.env.PHONE_OWNER_SECRET : randomBytes(32).toString('hex')]
      );
    }
    if (!state.owner_chat_access_ready) {
      await client.query(`
        ALTER TABLE temporary_credentials ADD COLUMN IF NOT EXISTS is_owner_access BOOLEAN NOT NULL DEFAULT FALSE;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_room_owner_chat_access
          ON temporary_credentials(room_id) WHERE is_owner_access;
      `);
    }
    if (!state.owner_auth_id_ready) {
      await client.query('ALTER TABLE room_owner_accounts ADD COLUMN IF NOT EXISTS auth_id UUID NOT NULL DEFAULT gen_random_uuid()');
    }
    if (!state.room_deletion_requests_ready) {
      await client.query(`
        CREATE TABLE IF NOT EXISTS room_deletion_requests (
          id SERIAL PRIMARY KEY,
          room_id INTEGER NOT NULL UNIQUE REFERENCES chat_rooms(id) ON DELETE CASCADE,
          phone_number VARCHAR(16) NOT NULL,
          message VARCHAR(500) NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
    }

    if (!state.deletion_request_phone_key_ready) {
      await client.query(`
        ALTER TABLE room_deletion_requests ADD COLUMN IF NOT EXISTS owner_phone_key CHAR(64);
        UPDATE room_deletion_requests d SET owner_phone_key = r.owner_phone_key
        FROM chat_rooms r WHERE r.id = d.room_id AND d.owner_phone_key IS NULL;
        ALTER TABLE room_deletion_requests ALTER COLUMN owner_phone_key SET NOT NULL,
          ALTER COLUMN room_id DROP NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_room_deletion_requests_phone_key
          ON room_deletion_requests(owner_phone_key);
      `);
    }

    if (!state.room_guest_profiles_ready) {
      await client.query(`
        CREATE TABLE IF NOT EXISTS room_guest_profiles (
          session_id CHAR(64) PRIMARY KEY,
          room_id INTEGER NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
          display_name VARCHAR(64) NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_room_guest_profiles_expiry ON room_guest_profiles(expires_at);
      `);
    }

    if (bootstrapAdminHash) {
      await client.query(
        `INSERT INTO admins (username, password_hash)
         SELECT 'admin', $1 WHERE NOT EXISTS (SELECT 1 FROM admins)`,
        [bootstrapAdminHash]
      );
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = initializeDatabase;
