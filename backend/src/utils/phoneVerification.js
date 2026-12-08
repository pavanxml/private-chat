const { createHmac } = require('node:crypto');
const env = require('../config/env');
const { AppError } = require('../middleware/errorHandler');
const textbee = require('./textbeeVerification');

const verificationSidPattern = /^VE[0-9a-f]{32}$/i;

function normalizePhone(value) {
  const number = typeof value === 'string' && value.length <= 40 ? value.trim().replace(/[\s().-]/g, '') : '';
  if (!/^\+[1-9]\d{7,14}$/.test(number)) {
    throw new AppError('Enter your mobile number with its country code.', 400);
  }
  return number;
}

function requireOwnerSecret() {
  if (!env.PHONE_OWNER_SECRET || env.PHONE_OWNER_SECRET.length < 32) {
    throw new AppError('Mobile verification is currently unavailable.', 503);
  }
}

function requireTwilioConfig() {
  if (
    !/^VA[0-9a-f]{32}$/i.test(env.TWILIO_VERIFY_SERVICE_SID) ||
    !/^SK[0-9a-f]{32}$/i.test(env.TWILIO_API_KEY_SID) || !env.TWILIO_API_KEY_SECRET
  ) {
    throw new AppError('Mobile verification is currently unavailable.', 503);
  }
}

function phoneOwnerKey(number) {
  requireOwnerSecret();
  return createHmac('sha256', env.PHONE_OWNER_SECRET).update(number).digest('hex');
}

function isVerificationId(id) {
  return typeof id === 'string' && (verificationSidPattern.test(id) || textbee.challengeIdPattern.test(id));
}

async function verifyRequest(endpoint, fields) {
  requireTwilioConfig();
  const credentials = Buffer.from(`${env.TWILIO_API_KEY_SID}:${env.TWILIO_API_KEY_SECRET}`).toString('base64');
  const url = `https://verify.twilio.com/v2/Services/${env.TWILIO_VERIFY_SERVICE_SID}/${endpoint}`;
  try {
    return await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Basic ${credentials}` },
      body: new URLSearchParams(fields),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new AppError('Mobile verification is currently unavailable. Try again shortly.', 503);
  }
}

async function sendCode(phone, phoneKey) {
  if (env.TEXTBEE_API_KEY) return textbee.sendCode(phone, phoneKey);
  const response = await verifyRequest('Verifications', { To: phone, Channel: 'sms' });
  if (response.status === 429) throw new AppError('Too many code requests. Try again later.', 429);
  if (response.status === 400) throw new AppError('The code could not be sent to that number. Check the number and try again.', 400);
  if (!response.ok) throw new AppError('Mobile verification is currently unavailable.', 503);
  const result = await response.json().catch(() => null);
  if (result?.status !== 'pending' || !verificationSidPattern.test(result.sid)) {
    throw new AppError('A verification code could not be sent. Try again shortly.', 503);
  }
  return result.sid;
}

async function checkCode(verificationSid, phoneKey, code) {
  requireOwnerSecret();
  if (textbee.challengeIdPattern.test(verificationSid)) return textbee.checkCode(verificationSid, phoneKey, code);
  const response = await verifyRequest('VerificationCheck', { VerificationSid: verificationSid, Code: code });
  if (response.status === 429) throw new AppError('Too many attempts. Request a new code later.', 429);
  if ([400, 404].includes(response.status)) return false;
  if (!response.ok) throw new AppError('Mobile verification is currently unavailable.', 503);
  const result = await response.json().catch(() => null);
  return result?.sid === verificationSid && result.status === 'approved' && result.valid === true;
}

module.exports = { normalizePhone, phoneOwnerKey, isVerificationId, sendCode, checkCode };
