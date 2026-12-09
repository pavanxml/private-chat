const { AppError } = require('../middleware/errorHandler');

function normalizePhone(value) {
  const number = typeof value === 'string' && value.length <= 40 ? value.trim().replace(/[\s().-]/g, '') : '';
  if (!/^\+[1-9]\d{7,14}$/.test(number)) {
    throw new AppError('Enter your mobile number with its country code.', 400);
  }
  return number;
}

module.exports = { normalizePhone };
