const express = require('express');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { createHmac } = require('node:crypto');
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
const { normalizePhone, isVerificationId, sendCode, checkCode } = require('../utils/phoneVerification');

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
  req.phoneNumber = normalizePhone(req.body?.phone);
  const { rows: [secret] } = await pool.query("SELECT value FROM settings WHERE key = 'room_owner_code_secret'");
  req.phoneKey = createHmac('sha256', secret.value).update(req.phoneNumber).digest('hex');
  next();
});

function issueOwnerToken(res, key) {
  const token = jwt.sign({ role: 'room_owner', sub: key, accessCode: true }, env.JWT_SECRET, { expiresIn: '30m' });
  return res.set('Cache-Control', 'no-store').json({ success: true, data: { token } });
}

async function saveCode(phoneKey, code, existingOwner) {
  const hash = await bcrypt.hash(code, env.BCRYPT_SALT_ROUNDS);
  const { rowCount } = await pool.query(
    `INSERT INTO room_owner_accounts (owner_phone_key, access_code_hash)
     SELECT $1, $2 WHERE $3::boolean OR NOT EXISTS (SELECT 1 FROM chat_rooms WHERE owner_phone_key = $1)
     ON CONFLICT (owner_phone_key) DO NOTHING`,
    [phoneKey, hash, existingOwner]
  );
  if (!rowCount) throw new AppError('This number already has room access. Sign in with your code or recover an older room.', 409);
}

router.post('/account/setup', accessLimit, readAccessPhone, phoneLimit, accessCode, validate, run(async (req, res) => {
  await saveCode(req.phoneKey, req.body.accessCode, false);
  return issueOwnerToken(res, req.phoneKey);
}));

router.post('/account/login', accessLimit, readAccessPhone, phoneLimit, accessCode, validate, run(async (req, res) => {
  const { rows: [account] } = await pool.query(
    'SELECT access_code_hash FROM room_owner_accounts WHERE owner_phone_key = $1', [req.phoneKey]
  );
  if (!account || !await bcrypt.compare(req.body.accessCode, account.access_code_hash)) {
    throw new AppError(codeMismatch, 401);
  }
  return issueOwnerToken(res, req.phoneKey);
}));

async function isLegacyOwner(key) {
  const { rowCount } = await pool.query(
    `SELECT 1 FROM chat_rooms WHERE owner_phone_key = $1 AND NOT EXISTS
     (SELECT 1 FROM room_owner_accounts WHERE owner_phone_key = $1)`, [key]
  );
  return rowCount > 0;
}

// Recovery is limited to rooms created before access codes were introduced.
router.post('/verification/start',
  limit(8, 'Too many code requests. Try again later.'),
  readAccessPhone,
  limit(3, 'Too many codes requested for this number. Try again later.', (req) => req.phoneKey),
  run(async (req, res) => {
    if (!await isLegacyOwner(req.phoneKey)) throw new AppError('This number does not have an older room to recover.', 404);
    const sid = await sendCode(req.phoneNumber, req.phoneKey);
    const challenge = jwt.sign({ role: 'phone_challenge', sub: req.phoneKey, sid }, env.JWT_SECRET, { expiresIn: '10m' });
    res.set('Cache-Control', 'no-store').json({ success: true, data: { challenge } });
  })
);

router.post('/verification/check',
  limit(20, 'Too many verification attempts. Try again later.'),
  body('code').isString().trim().matches(/^\d{4,10}$/).withMessage('Enter the code from your text message.'),
  validate,
  run(async (req, res) => {
    let challenge;
    try {
      challenge = jwt.verify(req.body.challenge, env.JWT_SECRET);
    } catch {
      throw new AppError('Request a new verification code.', 400);
    }
    if (challenge.role !== 'phone_challenge' || !/^[a-f0-9]{64}$/.test(challenge.sub) || !isVerificationId(challenge.sid)) {
      throw new AppError('Request a new verification code.', 400);
    }
    if (!await isLegacyOwner(challenge.sub) || !await checkCode(challenge.sid, challenge.sub, req.body.code)) {
      throw new AppError('The code is incorrect or expired.', 400);
    }
    const token = jwt.sign({ role: 'room_owner_setup', sub: challenge.sub }, env.JWT_SECRET, { expiresIn: '10m' });
    res.set('Cache-Control', 'no-store').json({ success: true, data: { token } });
  })
);

router.post('/account/recover', requireRoomOwner, accessCode, validate, run(async (req, res) => {
  if (!await isLegacyOwner(req.roomOwnerKey)) throw new AppError('There is no older room to recover.', 404);
  await saveCode(req.roomOwnerKey, req.body.accessCode, true);
  return issueOwnerToken(res, req.roomOwnerKey);
}));

router.use(requireRoomOwner);
router.use((req, res, next) => {
  if (!req.roomOwnerHasAccessCode) return next(new AppError('Sign in with your room access code to continue.', 401));
  res.set('Cache-Control', 'no-store');
  return next();
});

async function findRoom(ownerKey) {
  const { rows } = await pool.query(`SELECT ${roomFields} FROM chat_rooms WHERE owner_phone_key = $1`, [ownerKey]);
  return rows[0] ?? null;
}

router.get('/room', run(async (req, res) => {
  res.json({ success: true, data: await findRoom(req.roomOwnerKey) });
}));

router.post('/room',
  body('name').isString().trim().isLength({ min: 1, max: 128 }).withMessage('Enter a room name of up to 128 characters.'),
  validate,
  run(async (req, res) => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { rows: [room] } = await pool.query(
        `INSERT INTO chat_rooms (room_code, name, owner_phone_key)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING ${roomFields}`,
        [generateRoomCode(), req.body.name, req.roomOwnerKey]
      );
      if (room) return res.status(201).json({ success: true, data: room });
      if (await findRoom(req.roomOwnerKey)) throw new AppError('This mobile number already has a room.', 409);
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
       SELECT id, room_code, name, status FROM chat_rooms WHERE id = $1 AND owner_phone_key = $2 FOR SHARE
     ), access AS (
       INSERT INTO temporary_credentials (room_id, password_hash, is_owner_access)
       SELECT id, '!', TRUE FROM room WHERE status = 'open'
       ON CONFLICT (room_id) WHERE is_owner_access DO UPDATE SET is_active = TRUE
       RETURNING id
     )
     SELECT room.*, access.id AS owner_access_id FROM room LEFT JOIN access ON TRUE`, [req.params.id, req.roomOwnerKey]
  );
  if (!room) throw new AppError('Room not found.', 404);
  if (!room.owner_access_id) throw new AppError('This chat room has been closed by the admin.', 410);
  return startGuestSession(res, room, { id: room.owner_access_id, username: displayName }, displayName);
}));

router.get('/room/:id/invites', validateRoomId, run(async (req, res, next) => {
  const room = await findRoom(req.roomOwnerKey);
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
  const { rows: [room] } = await pool.query(
    'DELETE FROM chat_rooms WHERE id = $1 AND owner_phone_key = $2 RETURNING id', [req.params.id, req.roomOwnerKey]
  );
  if (!room) throw new AppError('Room not found.', 404);
  req.app.get('socketBridge')?.broadcastRoomClosed(room.id);
  res.json({ success: true, message: 'Room deleted.' });
}));

module.exports = router;
