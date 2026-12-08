const webpush = require('web-push');
const pool = require('../config/db');
const env = require('../config/env');
const logger = require('../utils/logger');
const { AppError } = require('../middleware/errorHandler');

const vapidDetails = env.PUSH_PUBLIC_KEY && env.PUSH_PRIVATE_KEY && env.PUSH_SUBJECT
  ? { publicKey: env.PUSH_PUBLIC_KEY, privateKey: env.PUSH_PRIVATE_KEY, subject: env.PUSH_SUBJECT }
  : undefined;
const hosts = new Set(['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', 'wns.windows.com']);
const keyPattern = /^[A-Za-z0-9_-]+$/;

function allowedEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 2000) return false;
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && hosts.has(url.hostname) && !url.port && !url.username && !url.password;
  } catch {
    return false;
  }
}

function getPushKey(_req, res) {
  res.json({ success: true, data: vapidDetails ? vapidDetails.publicKey : null });
}

async function saveSubscription(req, res, next) {
  try {
    const { endpoint, keys } = req.body ?? {};
    if (!vapidDetails) throw new AppError('Background push is unavailable.', 503);
    if (!allowedEndpoint(endpoint) || typeof keys?.p256dh !== 'string' || typeof keys?.auth !== 'string' ||
      keys.p256dh.length !== 87 || keys.auth.length !== 22 || !keyPattern.test(keys.p256dh) || !keyPattern.test(keys.auth)) {
      throw new AppError('Invalid browser push subscription.', 400);
    }
    const { roomId, credentialId, expires, sessionId } = req.guest;
    await pool.query(
      `INSERT INTO push_subscriptions (endpoint, room_id, credential_id, p256dh, auth, expires_at, session_id)
       SELECT $1, r.id, c.id, $4, $5, to_timestamp($6), $7
       FROM chat_rooms r JOIN temporary_credentials c ON c.room_id = r.id
       WHERE r.id = $2 AND c.id = $3 AND r.status = 'open' AND c.is_active AND (c.expires_at IS NULL OR c.expires_at > now())
       ON CONFLICT (endpoint) DO UPDATE SET room_id = EXCLUDED.room_id, credential_id = EXCLUDED.credential_id,
       p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, expires_at = EXCLUDED.expires_at, session_id = EXCLUDED.session_id`,
      [endpoint, roomId, credentialId, keys.p256dh, keys.auth, expires, sessionId]
    );
    return res.sendStatus(204);
  } catch (error) { return next(error); }
}

async function deleteSubscription(req, res, next) {
  try {
    await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1 AND room_id = $2 AND credential_id = $3 AND session_id = $4',
      [req.body?.endpoint, req.guest.roomId, req.guest.credentialId, req.guest.sessionId]);
    return res.sendStatus(204);
  } catch (error) { return next(error); }
}

async function notifyRoom(roomId, sender, messageId) {
  if (!vapidDetails) return;
  try {
    const { rows } = await pool.query(
      `SELECT endpoint, p256dh, auth, room_code FROM push_subscriptions p
       JOIN chat_rooms r ON r.id = p.room_id JOIN temporary_credentials c ON c.id = p.credential_id
       WHERE p.room_id = $1 AND p.session_id <> $2 AND r.status = 'open'
       AND c.is_active AND (c.expires_at IS NULL OR c.expires_at > now()) AND p.expires_at > now()`, [roomId, sender]
    );
    await Promise.all(rows.map(async ({ endpoint, p256dh, auth, room_code: code }) => {
      if (!allowedEndpoint(endpoint)) return;
      try {
        await webpush.sendNotification({ endpoint, keys: { p256dh, auth } },
          JSON.stringify({ path: `/chat/${code}/room`, id: String(messageId) }),
          { vapidDetails, TTL: 90, timeout: 6000 });
      } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 410) {
          await pool.query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
        }
      }
    }));
  } catch (error) {
    logger.error('Could not send room notifications', error);
  }
}

module.exports = { getPushKey, saveSubscription, deleteSubscription, notifyRoom };
