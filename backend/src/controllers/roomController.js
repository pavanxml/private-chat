const pool = require('../config/db');
const { generateRoomCode } = require('../utils/generateId');
const { AppError } = require('../middleware/errorHandler');
const { identifyOwnerPhone } = require('../utils/phoneNumber');

/** POST /api/rooms — Admin creates a new chat room. */
async function createRoom(req, res, next) {
  try {
    const { name } = req.body;
    const adminId = req.admin.id;

    let roomCode;
    let attempts = 0;
    // Ensure uniqueness of the generated room code.
    // (probabilistically near-instant; loop guards against the rare collision)
    while (attempts < 5) {
      roomCode = generateRoomCode();
      const exists = await pool.query('SELECT id FROM chat_rooms WHERE room_code = $1', [roomCode]);
      if (exists.rows.length === 0) break;
      attempts += 1;
    }

    const result = await pool.query(
      `INSERT INTO chat_rooms (room_code, name, status, created_by)
       VALUES ($1, $2, 'open', $3)
       RETURNING id, room_code, name, status, created_at`,
      [roomCode, name, adminId]
    );

    return res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/rooms — Admin lists all chat rooms. */
async function listRooms(req, res, next) {
  try {
    const result = await pool.query(
      `SELECT r.id, r.room_code, r.name, r.status, r.created_at, r.closed_at,
              (r.owner_phone_key IS NOT NULL OR (r.created_by IS NOT NULL AND r.created_by <> $1)) AS owner_managed,
              CASE WHEN d.id IS NOT NULL THEN json_build_object(
                'id', d.id, 'phone_number', d.phone_number, 'message', d.message, 'created_at', d.created_at
              ) END AS deletion_request,
              COUNT(DISTINCT au.id) AS online_count,
              COUNT(DISTINCT tc.id) AS credential_count
       FROM chat_rooms r
       LEFT JOIN active_users au ON au.room_id = r.id
       LEFT JOIN temporary_credentials tc ON tc.room_id = r.id AND tc.is_active AND NOT tc.is_owner_access
         AND (tc.expires_at IS NULL OR tc.expires_at > NOW())
       LEFT JOIN room_deletion_requests d ON d.room_id = r.id
       GROUP BY r.id, d.id
       ORDER BY r.created_at DESC`, [req.admin.id]
    );
    return res.set('Cache-Control', 'private, no-store').json({ success: true, data: result.rows });
  } catch (err) {
    return next(err);
  }
}

/** GET /api/rooms/:id — Admin views a single room's details. */
async function getRoom(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT id, room_code, name, status, created_by, created_at, closed_at FROM chat_rooms WHERE id = $1', [id]
    );
    if (result.rows.length === 0) throw new AppError('Room not found.', 404);
    return res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    return next(err);
  }
}

/** PATCH /api/rooms/:id/close — Admin closes a room (blocks new logins). */
async function closeRoom(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE chat_rooms SET status = 'closed', closed_at = NOW()
       WHERE id = $1 RETURNING id, room_code, name, status`,
      [id]
    );
    if (result.rows.length === 0) throw new AppError('Room not found.', 404);

    const socketBridge = req.app.get('socketBridge');
    if (socketBridge) socketBridge.broadcastRoomClosed(id);

    return res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    return next(err);
  }
}

/** PATCH /api/rooms/:id/reopen — Admin reopens a previously closed room. */
async function reopenRoom(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE chat_rooms SET status = 'open', closed_at = NULL
       WHERE id = $1 RETURNING id, room_code, name, status`,
      [id]
    );
    if (result.rows.length === 0) throw new AppError('Room not found.', 404);
    return res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    return next(err);
  }
}

/** DELETE /api/rooms/:id — Admin permanently deletes a room and all its data. */
async function deleteRoom(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM chat_rooms WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) throw new AppError('Room not found.', 404);
    req.app.get('socketBridge')?.broadcastRoomClosed(result.rows[0].id);
    return res.json({ success: true, message: 'Room deleted.' });
  } catch (err) {
    return next(err);
  }
}

/** DELETE /api/rooms/:id/messages — Admin clears chat history for a room. */
async function clearMessages(req, res, next) {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM messages WHERE room_id = $1', [id]);

    const socketBridge = req.app.get('socketBridge');
    if (socketBridge) socketBridge.broadcastHistoryCleared(id);

    return res.json({ success: true, message: 'Chat history cleared.' });
  } catch (err) {
    return next(err);
  }
}

async function findRoomByOwnerPhone(req, res, next) {
  try {
    const { key } = await identifyOwnerPhone(req.body?.phone);
    const { rows: [room] } = await pool.query(
      'SELECT id, room_code, name, status, created_at FROM chat_rooms WHERE owner_phone_key = $1', [key]
    );
    return res.set('Cache-Control', 'private, no-store').json({ success: true, data: room ?? null });
  } catch (error) {
    return next(error);
  }
}

async function listDeletionRequests(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT d.id, d.phone_number, d.message, d.created_at,
              CASE WHEN r.id IS NOT NULL THEN json_build_object(
                'id', r.id, 'name', r.name, 'room_code', r.room_code, 'status', r.status
              ) END AS room
       FROM room_deletion_requests d LEFT JOIN chat_rooms r ON r.id = d.room_id
       ORDER BY d.created_at DESC, d.id DESC`
    );
    return res.set('Cache-Control', 'private, no-store').json({ success: true, data: rows });
  } catch (error) {
    return next(error);
  }
}

async function approveDeletionRequest(req, res, next) {
  if (req.body?.confirmed !== true) return next(new AppError('Confirm the deletion before approving this request.', 400));

  const { requestId } = req.params;
  const missing = new AppError('This deletion request is no longer pending.', 404);
  let client;
  let roomId;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const { rows: [request] } = await client.query(
      `SELECT d.room_id AS id, d.owner_phone_key FROM room_deletion_requests d WHERE d.id = $1`, [requestId]
    );
    if (!request) throw missing;
    if (!request.id) throw new AppError('This request does not match a room.', 409);

    // Lock the account before the room, as room creation does.
    await client.query('SELECT 1 FROM room_owner_accounts WHERE owner_phone_key = $1 FOR UPDATE', [request.owner_phone_key]);
    const { rowCount: roomCount } = await client.query(
      'SELECT 1 FROM chat_rooms WHERE id = $1 AND owner_phone_key = $2 FOR UPDATE', [request.id, request.owner_phone_key]
    );
    if (!roomCount) throw missing;

    const { rowCount: requestCount } = await client.query(
      'DELETE FROM room_deletion_requests WHERE id = $1 AND room_id = $2', [requestId, request.id]
    );
    if (!requestCount) throw missing;
    await client.query('DELETE FROM chat_rooms WHERE id = $1', [request.id]);
    await client.query('DELETE FROM room_owner_accounts WHERE owner_phone_key = $1', [request.owner_phone_key]);
    await client.query('COMMIT');
    roomId = request.id;
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => {});
    return next(error);
  } finally {
    client?.release();
  }

  req.app.get('socketBridge')?.broadcastRoomClosed(roomId);
  return res.json({ success: true, message: 'Room deleted. This number can set a new access code.' });
}

async function dismissDeletionRequest(req, res, next) {
  try {
    const { rowCount } = await pool.query('DELETE FROM room_deletion_requests WHERE id = $1', [req.params.requestId]);
    if (!rowCount) throw new AppError('This deletion request is no longer pending.', 404);
    return res.json({ success: true, message: 'Deletion request dismissed.' });
  } catch (error) {
    return next(error);
  }
}

module.exports = {
  createRoom,
  listRooms,
  getRoom,
  closeRoom,
  reopenRoom,
  deleteRoom,
  clearMessages,
  findRoomByOwnerPhone,
  listDeletionRequests,
  approveDeletionRequest,
  dismissDeletionRequest,
};
