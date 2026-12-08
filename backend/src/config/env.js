require('dotenv').config();

function required(name, fallback) {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

module.exports = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: parseInt(process.env.PORT || '5000', 10),

  DATABASE_URL: required('DATABASE_URL'),

  JWT_SECRET: required('JWT_SECRET'),
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '12h',
  ADMIN_JWT_EXPIRES_IN: process.env.ADMIN_JWT_EXPIRES_IN || '8h',

  CORS_ORIGIN: process.env.CORS_ORIGIN || 'http://localhost:5173',

  PUSH_PUBLIC_KEY: process.env.PUSH_PUBLIC_KEY,
  PUSH_PRIVATE_KEY: process.env.PUSH_PRIVATE_KEY,
  PUSH_SUBJECT: process.env.PUSH_SUBJECT,
  WEBRTC_ICE_SERVERS: JSON.parse(process.env.WEBRTC_ICE_SERVERS || '[]'),
  BCRYPT_SALT_ROUNDS: parseInt(process.env.BCRYPT_SALT_ROUNDS || '12', 10),
  PHONE_OWNER_SECRET: process.env.PHONE_OWNER_SECRET,
  TEXTBEE_API_KEY: process.env.TEXTBEE_API_KEY,
  TEXTBEE_DEVICE_ID: process.env.TEXTBEE_DEVICE_ID,
  TWILIO_VERIFY_SERVICE_SID: process.env.TWILIO_VERIFY_SERVICE_SID,
  TWILIO_API_KEY_SID: process.env.TWILIO_API_KEY_SID,
  TWILIO_API_KEY_SECRET: process.env.TWILIO_API_KEY_SECRET,
};
