const { createHmac, randomInt, randomUUID } = require('node:crypto');
const pool = require('../config/db');
const env = require('../config/env');
const { AppError } = require('../middleware/errorHandler');

const challengeIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function codeHash(phoneKey, challengeId, code) {
  return createHmac('sha256', env.PHONE_OWNER_SECRET)
    .update(`textbee-otp:${phoneKey}:${challengeId}:${code}`)
    .digest('hex');
}

async function sendCode(phone, phoneKey) {
  const id = randomUUID();
  const code = String(randomInt(1000000)).padStart(6, '0');
  await pool.query('DELETE FROM phone_verifications WHERE expires_at <= NOW()');
  const { rowCount } = await pool.query(
    `INSERT INTO phone_verifications (owner_phone_key, challenge_id, code_hash, expires_at, retry_at)
     VALUES ($1, $2, $3, NOW() + INTERVAL '10 minutes', NOW() + INTERVAL '1 minute')
     ON CONFLICT (owner_phone_key) DO UPDATE SET
       challenge_id = EXCLUDED.challenge_id, code_hash = EXCLUDED.code_hash,
       expires_at = EXCLUDED.expires_at, retry_at = EXCLUDED.retry_at, attempts = 0, consumed = FALSE
     WHERE phone_verifications.retry_at <= NOW()`,
    [phoneKey, id, codeHash(phoneKey, id, code)]
  );
  if (!rowCount) throw new AppError('Wait a minute before requesting another code.', 429);

  let response;
  try {
    response = await fetch('https://api.textbee.dev/api/v1/gateway/send-sms', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': env.TEXTBEE_API_KEY,
        'Idempotency-Key': id,
      },
      body: JSON.stringify({
        deviceId: env.TEXTBEE_DEVICE_ID,
        recipients: [phone],
        message: `Your Private Chat code is ${code}. It expires in 10 minutes. Do not share it.`,
      }),
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new AppError('Mobile verification is currently unavailable. Try again shortly.', 503);
  }
  if (response.status === 429) throw new AppError('SMS sending limit reached. Try again later.', 429);
  const result = response.ok ? await response.json().catch(() => null) : null;
  if (result?.data?.success !== true) {
    throw new AppError('A verification code could not be sent. Try again shortly.', 503);
  }
  return id;
}

async function checkCode(id, phoneKey, code) {
  const { rows: [result] } = await pool.query(
    `UPDATE phone_verifications
     SET attempts = attempts + 1, consumed = (code_hash = $3)
     WHERE owner_phone_key = $1 AND challenge_id = $2
       AND expires_at > NOW() AND attempts < 5 AND NOT consumed
     RETURNING consumed`,
    [phoneKey, id, codeHash(phoneKey, id, code)]
  );
  return result?.consumed === true;
}

module.exports = { challengeIdPattern, sendCode, checkCode };
