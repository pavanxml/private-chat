const pool = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { removeUpload } = require('./uploads');

// An old request must never authorize changes to a later account or room.
// "d" is the deletion request and "a" the account for the same phone key.
const canResetAccess = `d.room_id IS NULL AND a.auth_id IS NOT NULL AND a.created_at <= d.created_at
  AND NOT EXISTS (SELECT 1 FROM chat_rooms r WHERE r.owner_phone_key = d.owner_phone_key)`;

async function deleteRoomAndAccess({ roomId, owner, requestId, resetOnly = false }) {
  const client = await pool.connect();
  const missing = new AppError('Room not found.', 404);
  const stale = new AppError('This request no longer matches the account or room. Refresh and review it again.', 409);
  let files = [];
  try {
    await client.query('BEGIN');
    let key;
    if (requestId) {
      const { rows: [request] } = await client.query(
        'SELECT room_id, owner_phone_key FROM room_deletion_requests WHERE id = $1', [requestId]
      );
      if (!request || resetOnly !== (request.room_id === null)) throw stale;
      roomId = request.room_id;
      key = request.owner_phone_key;
    } else {
      const { rows: [room] } = await client.query(
        'SELECT owner_phone_key FROM chat_rooms WHERE id = $1', [roomId]
      );
      if (!room || (owner && room.owner_phone_key !== owner.key)) throw missing;
      key = room.owner_phone_key;
    }

    // Creating a room takes a shared lock on this same account. Check again
    // after taking the lock so a concurrent creation cannot lose its code.
    if (key) {
      const { rows: [account] } = await client.query(
        'SELECT auth_id FROM room_owner_accounts WHERE owner_phone_key = $1 FOR UPDATE', [key]
      );
      if (owner && account?.auth_id !== owner.authId) throw missing;
    }
    if (resetOnly) {
      const { rowCount } = await client.query(
        `DELETE FROM room_deletion_requests d USING room_owner_accounts a
         WHERE d.id = $1 AND d.owner_phone_key = $2 AND a.owner_phone_key = d.owner_phone_key
           AND ${canResetAccess}`, [requestId, key]
      );
      if (!rowCount) throw stale;
    } else {
      const { rowCount } = await client.query(
        'SELECT 1 FROM chat_rooms WHERE id = $1 AND owner_phone_key IS NOT DISTINCT FROM $2 FOR UPDATE',
        [roomId, key]
      );
      if (!rowCount) throw requestId ? stale : missing;
      if (requestId) {
        const result = await client.query(
          'DELETE FROM room_deletion_requests WHERE id = $1 AND room_id = $2 AND owner_phone_key = $3',
          [requestId, roomId, key]
        );
        if (!result.rowCount) throw stale;
      }
      files = (await client.query(
        'SELECT file_url FROM messages WHERE room_id = $1 AND file_url IS NOT NULL', [roomId]
      )).rows;
      await client.query('DELETE FROM chat_rooms WHERE id = $1', [roomId]);
    }
    if (key) await client.query('DELETE FROM room_owner_accounts WHERE owner_phone_key = $1', [key]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
  // Leave files intact if the database transaction rolled back.
  for (const file of files) await removeUpload(file.file_url);
  return roomId;
}

module.exports = { deleteRoomAndAccess, canResetAccess };
