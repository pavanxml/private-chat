const express = require('express');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const { body, param } = require('express-validator');
const pool = require('../config/db');
const env = require('../config/env');
const { requireRoomOwner } = require('../middleware/auth');
const { AppError } = require('../middleware/errorHandler');
const validate = require('../middleware/validate');
const { generateRoomCode } = require('../utils/generateId');
const { generateCredentials } = require('../controllers/credentialController');
const { normalizePhone, phoneOwnerKey, isVerificationId, sendCode, checkCode } = require('../utils/phoneVerification');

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

function readPhone(req, _res, next) {
  req.phoneNumber = normalizePhone(req.body?.phone);
  req.phoneKey = phoneOwnerKey(req.phoneNumber);
  next();
}

router.post('/verification/start',
  limit(8, 'Too many code requests. Try again later.'),
  readPhone,
  limit(3, 'Too many codes requested for this number. Try again later.', (req) => req.phoneKey),
  run(async (req, res) => {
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
    if (!await checkCode(challenge.sid, challenge.sub, req.body.code)) {
      throw new AppError('The code is incorrect or expired.', 400);
    }
    const token = jwt.sign({ role: 'room_owner', sub: challenge.sub }, env.JWT_SECRET, { expiresIn: '30m' });
    res.set('Cache-Control', 'no-store').json({ success: true, data: { token } });
  })
);

router.use(requireRoomOwner);
router.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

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

router.post('/room/:id/invites',
  validateRoomId,
  limit(15, 'Too many invites requested. Try again later.', (req) => req.roomOwnerKey),
  run(async (req, res, next) => {
    const room = await findRoom(req.roomOwnerKey);
    if (!room || room.id !== Number(req.params.id)) throw new AppError('Room not found.', 404);
    req.body = { expiresInHours: 24 };
    return generateCredentials(req, res, next);
  })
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
