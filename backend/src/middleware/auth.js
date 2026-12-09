const jwt = require('jsonwebtoken');
const { createHash } = require('crypto');
const env = require('../config/env');
const pool = require('../config/db');

const guestSessionId = (token) => createHash('sha256').update(token).digest('hex');

function extractToken(req) {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7);
  }
  return null;
}

/** Requires a valid Admin JWT. Populates req.admin. */
function requireAdmin(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ success: false, message: 'Missing authentication token.' });
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET);
    if (payload.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Admin access required.' });
    }
    req.admin = { id: payload.sub, username: payload.username };
    return next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
  }
}

/** Requires a valid Guest (room user) JWT. Populates req.guest. */
function requireGuest(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ success: false, message: 'Missing authentication token.' });
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET);
    if (payload.role !== 'guest') {
      return res.status(403).json({ success: false, message: 'Guest access required.' });
    }
    req.guest = {
      roomId: payload.roomId,
      credentialId: payload.sub,
      expires: payload.exp,
      sessionId: guestSessionId(token),
      roomCode: payload.roomCode,
      username: payload.username,
      displayName: payload.displayName ?? payload.username,
    };
    return next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
  }
}

async function requireRoomOwner(req, res, next) {
  const unauthorized = () => res.status(401).json({ success: false, message: 'Sign in with your room access code to continue.' });
  let payload;
  try {
    payload = jwt.verify(extractToken(req), env.JWT_SECRET);
  } catch {
    return unauthorized();
  }
  if (payload.role !== 'room_owner' || !/^[a-f0-9]{64}$/.test(payload.sub) ||
      !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(payload.authId)) return unauthorized();
  try {
    const { rowCount } = await pool.query(
      'SELECT 1 FROM room_owner_accounts WHERE owner_phone_key = $1 AND auth_id = $2', [payload.sub, payload.authId]
    );
    if (!rowCount) return unauthorized();
    req.roomOwnerKey = payload.sub;
    req.roomOwnerAuthId = payload.authId;
    return next();
  } catch (error) {
    return next(error);
  }
}

module.exports = { requireAdmin, requireGuest, requireRoomOwner, extractToken, guestSessionId };
