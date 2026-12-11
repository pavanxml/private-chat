const bcrypt = require('bcryptjs');
const { randomUUID } = require('crypto');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const env = require('../config/env');
const { AppError } = require('../middleware/errorHandler');
const { extractToken, guestSessionId } = require('../middleware/auth');
const { normalizeDisplayName, displayNameError, displayNameInUse } = require('../utils/displayName');
const { roomNameTaken } = require('../sockets/presence');

async function startGuestSession(res, room, credential, displayName, previousToken) {
  let resumed;
  if (typeof previousToken === 'string' && previousToken.length <= 4096) {
    let previous;
    try { previous = jwt.verify(previousToken, env.JWT_SECRET); } catch { /* A fresh join can proceed. */ }
    if (previous?.role === 'guest' && previous.roomId === room.id && previous.sub === credential.id) {
      const sessionId = guestSessionId(previousToken);
      const { rows: [profile] } = await pool.query(
        'SELECT display_name FROM room_guest_profiles WHERE session_id = $1 AND room_id = $2 AND expires_at > NOW()',
        [sessionId, room.id]
      );
      if (normalizeDisplayName(profile?.display_name ?? previous.displayName ?? previous.username) === displayName) {
        resumed = { sessionId, username: previous.username };
      }
    }
  }
  if (roomNameTaken(room.id, displayName, resumed?.sessionId)) throw new AppError(displayNameInUse, 409);
  const token = resumed ? previousToken : jwt.sign(
    { sub: credential.id, roomId: room.id, roomCode: room.room_code, username: credential.username,
      displayName, role: 'guest' },
    env.JWT_SECRET,
    { expiresIn: env.JWT_EXPIRES_IN, jwtid: randomUUID() }
  );
  res.set('Cache-Control', 'no-store').json({
    success: true,
    data: { token, room: { id: room.id, roomCode: room.room_code, name: room.name },
      username: resumed?.username ?? credential.username, displayName },
  });
}

/**
 * POST /api/auth/admin/login
 * Body: { username, password }
 */
async function adminLogin(req, res, next) {
  try {
    const { username, password } = req.body;

    const result = await pool.query(
      'SELECT id, username, password_hash FROM admins WHERE username = $1',
      [username]
    );

    if (result.rows.length === 0) {
      throw new AppError('Invalid username or password.', 401);
    }

    const admin = result.rows[0];
    const passwordMatches = await bcrypt.compare(password, admin.password_hash);

    if (!passwordMatches) {
      throw new AppError('Invalid username or password.', 401);
    }

    const token = jwt.sign(
      { sub: admin.id, username: admin.username, role: 'admin' },
      env.JWT_SECRET,
      { expiresIn: env.ADMIN_JWT_EXPIRES_IN }
    );

    return res.json({
      success: true,
      data: {
        token,
        admin: { id: admin.id, username: admin.username },
      },
    });
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/auth/room/login
 * Body: { roomCode, username, password }
 * Multiple concurrent users can log in with the same credential set.
 */
async function roomLogin(req, res, next) {
  try {
    const { roomCode, username, password } = req.body;
    const displayName = normalizeDisplayName(req.body.displayName ?? username);
    if (!displayName) throw new AppError(displayNameError, 400);

    const roomResult = await pool.query(
      'SELECT id, room_code, name, status FROM chat_rooms WHERE room_code = $1 AND owner_phone_key IS NULL',
      [roomCode.toUpperCase()]
    );

    if (roomResult.rows.length === 0) {
      throw new AppError('Chat room not found.', 404);
    }

    const room = roomResult.rows[0];

    if (room.status === 'closed') {
      throw new AppError('This chat room has been closed by the admin.', 410);
    }

    const credResult = await pool.query(
      `SELECT id, username, password_hash, is_active, expires_at
       FROM temporary_credentials
       WHERE room_id = $1 AND username = $2 AND NOT is_owner_access`,
      [room.id, username]
    );

    if (credResult.rows.length === 0) {
      throw new AppError('Invalid credentials for this room.', 401);
    }

    const cred = credResult.rows[0];

    if (!cred.is_active) {
      throw new AppError('These credentials have been disabled by the admin.', 401);
    }

    if (cred.expires_at && new Date(cred.expires_at) < new Date()) {
      throw new AppError('These credentials have expired.', 401);
    }

    const passwordMatches = await bcrypt.compare(password, cred.password_hash);
    if (!passwordMatches) {
      throw new AppError('Invalid credentials for this room.', 401);
    }

    return await startGuestSession(res, room, cred, displayName, extractToken(req));
  } catch (err) {
    return next(err);
  }
}

async function joinRoomInvite(req, res, next) {
  try {
    const displayName = normalizeDisplayName(req.body?.displayName);
    if (!displayName) throw new AppError(displayNameError, 400);
    const invalid = new AppError('This invite is invalid or expired. Ask the room owner for a new one.', 401);
    const { inviteToken, roomCode, password } = req.body;
    if (typeof password !== 'string' || !password || Buffer.byteLength(password) > 72) {
      throw new AppError('Enter the password shared with your invite link.', 400);
    }
    if (typeof inviteToken !== 'string' || inviteToken.length > 1024 || typeof roomCode !== 'string') throw invalid;
    let invite;
    try {
      invite = jwt.verify(inviteToken, env.JWT_SECRET);
    } catch {
      throw invalid;
    }
    if (invite.role !== 'room_invite' || invite.roomCode !== roomCode.toUpperCase()) throw invalid;
    const { rows: [room] } = await pool.query(
      `SELECT r.id, r.room_code, r.name, c.id AS credential_id, c.username, c.password_hash
       FROM chat_rooms r JOIN temporary_credentials c ON c.room_id = r.id
       WHERE r.id = $1 AND r.room_code = $2 AND r.status = 'open' AND c.id = $3 AND c.is_active AND NOT c.is_owner_access
         AND (c.expires_at IS NULL OR c.expires_at > NOW())`,
      [invite.roomId, invite.roomCode, invite.sub]
    );
    if (!room) throw invalid;
    if (!await bcrypt.compare(password, room.password_hash)) {
      throw new AppError('That room password is incorrect.', 401);
    }
    return await startGuestSession(res, room, { id: room.credential_id, username: room.username ?? displayName },
      displayName, extractToken(req));
  } catch (error) {
    return next(error);
  }
}

/** GET /api/auth/me — returns whoever the current token represents. */
async function me(req, res) {
  if (req.admin) {
    return res.json({ success: true, data: { role: 'admin', ...req.admin } });
  }
  if (req.guest) {
    return res.json({ success: true, data: { role: 'guest', ...req.guest } });
  }
  return res.status(401).json({ success: false, message: 'Not authenticated.' });
}

module.exports = { adminLogin, roomLogin, joinRoomInvite, startGuestSession, me };
