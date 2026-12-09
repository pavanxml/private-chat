const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const env = require('../config/env');
const { generatePassword } = require('../utils/generateId');
const { AppError } = require('../middleware/errorHandler');

const ownsRoom = (room) => `
  ((${room}.owner_phone_key = $2 AND EXISTS (
      SELECT 1 FROM room_owner_accounts WHERE owner_phone_key = $2 AND auth_id = $4))
   OR ($3::int IS NOT NULL AND ${room}.owner_phone_key IS NULL
       AND (${room}.created_by IS NULL OR ${room}.created_by = $3)))`;
const owner = (req) => [req.roomOwnerKey ?? null, req.admin?.id ?? null, req.roomOwnerAuthId ?? null];

async function generateCredentials(req, res, next) {
  try {
    const { id } = req.params;
    const { expiresInHours } = req.body;
    const plainPassword = generatePassword();
    const passwordHash = await bcrypt.hash(plainPassword, env.BCRYPT_SALT_ROUNDS);
    const expiresAt = expiresInHours ? new Date(Date.now() + expiresInHours * 60 * 60 * 1000) : null;
    const { rows: [room] } = await pool.query(
      `WITH room AS (
         SELECT id, room_code, status FROM chat_rooms r WHERE id = $1 AND ${ownsRoom('r')} FOR SHARE
       ), invite AS (
         INSERT INTO temporary_credentials (room_id, password_hash, expires_at)
         SELECT id, $5, $6 FROM room WHERE status = 'open' RETURNING id, expires_at, created_at
       )
       SELECT room.id AS room_id, room.room_code, invite.id, invite.expires_at, invite.created_at
       FROM room LEFT JOIN invite ON TRUE`,
      [id, ...owner(req), passwordHash, expiresAt]
    );
    if (!room) {
      throw req.roomOwnerKey ? new AppError('Room not found.', 404)
        : new AppError('Only the room owner can create an invite.', 403);
    }
    if (!room.id) throw new AppError('Cannot create an invite for a closed room.', 400);

    const inviteToken = jwt.sign(
      { role: 'room_invite', sub: room.id, roomId: room.room_id, roomCode: room.room_code },
      env.JWT_SECRET,
      expiresInHours ? { expiresIn: Math.round(expiresInHours * 3600) } : {}
    );

    return res.set('Cache-Control', 'no-store').status(201).json({
      success: true,
      data: {
        id: room.id,
        roomCode: room.room_code,
        password: plainPassword,
        expiresAt: room.expires_at,
        expires_at: room.expires_at,
        created_at: room.created_at,
        joinUrl: `/chat/${room.room_code}#invite=${inviteToken}`,
      },
    });
  } catch (err) {
    return next(err);
  }
}

async function listCredentials(req, res, next) {
  try {
    const { id } = req.params;
    const { rows } = await pool.query(
      `SELECT id, username, expires_at, is_active, created_at FROM temporary_credentials
       WHERE room_id = $1 AND NOT is_owner_access ORDER BY created_at DESC`, [id]
    );
    return res.set('Cache-Control', 'private, no-store').json({ success: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

function disconnectInvite(req, roomId, credentialId) {
  const io = req.app.get('io');
  if (!io) return;
  const members = io.sockets.adapter.rooms.get(`room:${roomId}`);
  for (const id of members ?? []) {
    const socket = io.sockets.sockets.get(id);
    if (String(socket?.user.credentialId) === String(credentialId)) {
      socket.emit('force_disconnect', { reason: 'The room invite was revoked.' });
      socket.disconnect(true);
    }
  }
}

async function changeCredential(req, res, next) {
  try {
    const { id, credId } = req.params;
    const deleting = req.method === 'DELETE';
    const action = deleting ? 'DELETE FROM temporary_credentials c USING chat_rooms r'
      : 'UPDATE temporary_credentials c SET is_active = FALSE FROM chat_rooms r';
    const { rows: [changed] } = await pool.query(
      `${action}
       WHERE c.id = $1 AND r.id = c.room_id AND NOT c.is_owner_access AND ${ownsRoom('r')}
         AND ($5::int IS NULL OR r.id = $5)
       RETURNING c.id, c.room_id`, [credId, ...owner(req), id ?? null]
    );
    if (!changed) throw new AppError('Invite not found or managed by the room owner.', 404);
    disconnectInvite(req, changed.room_id, changed.id);
    return res.json({ success: true, message: deleting ? 'Invite deleted.' : 'Invite revoked.' });
  } catch (err) {
    return next(err);
  }
}

module.exports = { generateCredentials, listCredentials, changeCredential };
