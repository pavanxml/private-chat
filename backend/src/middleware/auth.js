const jwt = require('jsonwebtoken');
const { createHash } = require('crypto');
const env = require('../config/env');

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

function requireRoomOwner(req, res, next) {
  try {
    const payload = jwt.verify(extractToken(req), env.JWT_SECRET);
    if (['room_owner', 'room_owner_setup'].includes(payload.role) && /^[a-f0-9]{64}$/.test(payload.sub)) {
      req.roomOwnerKey = payload.sub;
      req.roomOwnerHasAccessCode = payload.role === 'room_owner' && payload.accessCode === true;
      return next();
    }
  } catch {
    // Missing and expired owner sessions use the same sign-in flow.
  }
  return res.status(401).json({ success: false, message: 'Sign in with your room access code to continue.' });
}

module.exports = { requireAdmin, requireGuest, requireRoomOwner, extractToken, guestSessionId };
