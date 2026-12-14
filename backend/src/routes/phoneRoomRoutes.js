const express = require('express');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { body, param } = require('express-validator');
const pool = require('../config/db');
const env = require('../config/env');
const { requireRoomOwner } = require('../middleware/auth');
const { AppError } = require('../middleware/errorHandler');
const validate = require('../middleware/validate');
const { generateRoomCode } = require('../utils/generateId');
const { generateCredentials, listCredentials, changeCredential } = require('../controllers/credentialController');
const { startGuestSession } = require('../controllers/authController');
const { normalizeDisplayName, displayNameError } = require('../utils/displayName');
const { identifyOwnerPhone } = require('../utils/phoneNumber');
const { deleteRoomAndAccess } = require('../utils/roomDeletion');

const router = express.Router();
const verificationWindow = 15 * 60 * 1000;
const roomFields = 'id, room_code, name, status, created_at';
const limit = (max, message, keyGenerator) => rateLimit({
  windowMs: verificationWindow,
  max,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message },
  ...(keyGenerator ? { keyGenerator } : {}),
});
const run = (handler) => (req, res, next) => Promise.resolve().then(() => handler(req, res, next)).catch(next);
const accessCode = body('accessCode').isString().matches(/^\d{6,12}$/).withMessage('Use an access code with 6 to 12 digits.');
const accessLimit = limit(15, 'Too many attempts. Try again later.');
const phoneLimit = limit(6, 'Too many attempts for this mobile number. Try again later.', (req) => req.phoneKey);
const codeMismatch = 'The mobile number or access code is incorrect.';

const readAccessPhone = run(async (req, _res, next) => {
  const { number, key } = await identifyOwnerPhone(req.body?.phone);
  req.phoneNumber = number;
  req.phoneKey = key;
  next();
});

function issueOwnerToken(res, key, authId) {
  const token = jwt.sign({ role: 'room_owner', sub: key, authId }, env.JWT_SECRET, { expiresIn: '30m' });
  return res.set('Cache-Control', 'no-store').json({ success: true, data: { token } });
}

// Current clients submit the name with the code so leaving setup halfway
// through cannot reserve a phone number. Older clients name the room later.
const setupName = body('roomName').optional().isString().trim().isLength({ min: 1, max: 128 });
router.post('/account/setup', accessLimit, readAccessPhone, phoneLimit, accessCode, setupName, validate, run(async (req, res) => {
  const hash = await bcrypt.hash(req.body.accessCode, env.BCRYPT_SALT_ROUNDS);
  const { rows: [account] } = await pool.query(
    `WITH account AS (
       INSERT INTO room_owner_accounts (owner_phone_key, access_code_hash)
       SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM chat_rooms WHERE owner_phone_key = $1)
       ON CONFLICT (owner_phone_key) DO NOTHING RETURNING auth_id, owner_phone_key
     ), room AS (
       INSERT INTO chat_rooms (room_code, name, owner_phone_key)
       SELECT $3, $4::varchar, owner_phone_key FROM account WHERE $4::varchar IS NOT NULL
     )
     SELECT auth_id FROM account`,
    [req.phoneKey, hash, generateRoomCode(), req.body.roomName ?? null]
  );
  if (!account) {
    throw new AppError('This number already has an access code. Sign in with your code or request help from the admin.', 409);
  }
  return issueOwnerToken(res, req.phoneKey, account.auth_id);
}));

router.post('/account/login', accessLimit, readAccessPhone, phoneLimit, accessCode, validate, run(async (req, res) => {
  const { rows: [account] } = await pool.query(
    'SELECT access_code_hash, auth_id FROM room_owner_accounts WHERE owner_phone_key = $1', [req.phoneKey]
  );
  if (!account || !await bcrypt.compare(req.body.accessCode, account.access_code_hash)) {
    throw new AppError(codeMismatch, 401);
  }
  return issueOwnerToken(res, req.phoneKey, account.auth_id);
}));

router.post('/deletion-requests',
  limit(8, 'Too many deletion requests. Try again later.'),
  readAccessPhone,
  limit(3, 'Too many requests for this mobile number. Try again later.', (req) => req.phoneKey),
  body('message').isString().trim().isLength({ min: 1, max: 500 }).withMessage('Enter a message of up to 500 characters.'),
  validate,
  run(async (req, res) => {
    await pool.query(
      `WITH matching_room AS (
         SELECT id FROM chat_rooms WHERE owner_phone_key = $1 FOR KEY SHARE
       )
       INSERT INTO room_deletion_requests (room_id, owner_phone_key, phone_number, message)
       VALUES ((SELECT id FROM matching_room), $1, $2, $3)
       ON CONFLICT (owner_phone_key) DO UPDATE SET
         id = EXCLUDED.id, room_id = EXCLUDED.room_id, message = EXCLUDED.message, created_at = EXCLUDED.created_at`,
      [req.phoneKey, req.phoneNumber, req.body.message]
    );
    res.set('Cache-Control', 'no-store').status(202).json({
      success: true,
      message: 'Your request has been sent to the admin for review.',
    });
  })
);

router.use(requireRoomOwner);
router.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

async function findRoom({ roomOwnerKey, roomOwnerAuthId }) {
  const { rows } = await pool.query(
    `SELECT ${roomFields} FROM chat_rooms WHERE owner_phone_key = $1
     AND EXISTS (SELECT 1 FROM room_owner_accounts WHERE owner_phone_key = $1 AND auth_id = $2)`,
    [roomOwnerKey, roomOwnerAuthId]
  );
  return rows[0] ?? null;
}

router.get('/room', run(async (req, res) => {
  res.json({ success: true, data: await findRoom(req) });
}));

router.post('/room',
  body('name').isString().trim().isLength({ min: 1, max: 128 }).withMessage('Enter a room name of up to 128 characters.'),
  validate,
  run(async (req, res) => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { rows: [room] } = await pool.query(
        `INSERT INTO chat_rooms (room_code, name, owner_phone_key)
         SELECT $1, $2, owner_phone_key FROM room_owner_accounts WHERE owner_phone_key = $3 AND auth_id = $4 FOR SHARE
         ON CONFLICT DO NOTHING RETURNING ${roomFields}`,
        [generateRoomCode(), req.body.name, req.roomOwnerKey, req.roomOwnerAuthId]
      );
      if (room) return res.status(201).json({ success: true, data: room });
      if (await findRoom(req)) throw new AppError('This mobile number already has a room.', 409);
    }
    throw new AppError('A room code could not be created. Try again.', 503);
  })
);

const validateRoomId = [param('id').isInt({ min: 1, max: 2147483647 }), validate];

router.post('/room/:id/join', validateRoomId, run(async (req, res) => {
  const displayName = normalizeDisplayName(req.body?.displayName);
  if (!displayName) throw new AppError(displayNameError, 400);
  const { rows: [room] } = await pool.query(
    `WITH room AS (
       SELECT id, room_code, name, status FROM chat_rooms WHERE id = $1 AND owner_phone_key = $2
         AND EXISTS (SELECT 1 FROM room_owner_accounts WHERE owner_phone_key = $2 AND auth_id = $3) FOR SHARE
     ), access AS (
       INSERT INTO temporary_credentials (room_id, password_hash, is_owner_access)
       SELECT id, '!', TRUE FROM room WHERE status = 'open'
       ON CONFLICT (room_id) WHERE is_owner_access DO UPDATE SET is_active = TRUE
       RETURNING id
     )
     SELECT room.*, access.id AS owner_access_id FROM room LEFT JOIN access ON TRUE`, [req.params.id, req.roomOwnerKey, req.roomOwnerAuthId]
  );
  if (!room) throw new AppError('Room not found.', 404);
  if (!room.owner_access_id) throw new AppError('This chat room has been closed by the admin.', 410);
  return startGuestSession(res, room, { id: room.owner_access_id, username: displayName }, displayName, req.body?.previousGuestToken);
}));

router.get('/room/:id/invites', validateRoomId, run(async (req, res, next) => {
  const room = await findRoom(req);
  if (!room || room.id !== Number(req.params.id)) throw new AppError('Room not found.', 404);
  return listCredentials(req, res, next);
}));

router.patch('/room/:id/invites/:credId/revoke', validateRoomId,
  param('credId').isInt({ min: 1, max: 2147483647 }), validate, changeCredential);

router.post('/room/:id/invites',
  validateRoomId,
  limit(15, 'Too many invites requested. Try again later.', (req) => req.roomOwnerKey),
  (req, res, next) => {
    req.body = { expiresInHours: 24 };
    return generateCredentials(req, res, next);
  }
);

router.delete('/room/:id', validateRoomId, run(async (req, res) => {
  const roomId = await deleteRoomAndAccess({
    roomId: Number(req.params.id), owner: { key: req.roomOwnerKey, authId: req.roomOwnerAuthId },
  });
  req.app.get('socketBridge')?.broadcastRoomClosed(roomId);
  res.json({ success: true, message: 'Room deleted.' });
}));

module.exports = router;
