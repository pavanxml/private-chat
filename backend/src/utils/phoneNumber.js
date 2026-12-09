const { createHmac } = require('node:crypto');
const pool = require('../config/db');
const { AppError } = require('../middleware/errorHandler');

function normalizePhone(value) {
  const number = typeof value === 'string' && value.length <= 40 ? value.trim().replace(/[\s().-]/g, '') : '';
  if (!/^\+[1-9]\d{7,14}$/.test(number)) {
    throw new AppError('Enter your mobile number with its country code.', 400);
  }
  return number;
}

async function identifyOwnerPhone(value) {
  const number = normalizePhone(value);
  const { rows: [secret] } = await pool.query("SELECT value FROM settings WHERE key = 'room_owner_code_secret'");
  const key = createHmac('sha256', secret.value).update(number).digest('hex');
  return { number, key };
}

module.exports = { identifyOwnerPhone };
