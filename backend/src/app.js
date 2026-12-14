const { existsSync } = require('node:fs');
const path = require('node:path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const env = require('./config/env');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const authRoutes = require('./routes/authRoutes');
const roomRoutes = require('./routes/roomRoutes');
const phoneRoomRoutes = require('./routes/phoneRoomRoutes');
const credentialRoutes = require('./routes/credentialRoutes');
const messageRoutes = require('./routes/messageRoutes');
const uploadRoutes = require('./routes/uploadRoutes');

function createApp() {
  const app = express();
  const frontend = path.join(__dirname, '../web');
  const entry = path.join(frontend, 'index.html');
  const servesFrontend = existsSync(entry);
  if (process.env.RENDER === 'true') app.set('trust proxy', 1);

  // ---- Security & parsing middleware ----
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' }, // allow serving uploaded files
      ...(servesFrontend && { contentSecurityPolicy: { directives: {
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"], // local MediaPipe camera effects
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        mediaSrc: ["'self'", 'blob:'],
      } } }),
    })
  );
  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(express.urlencoded({ extended: true, limit: '100kb' }));

  // Rate limit login endpoints to slow down credential brute-forcing.
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many attempts. Please try again later.' },
  });
  app.use('/api/auth/admin/login', loginLimiter);
  app.use(['/api/auth/room/login', '/api/auth/room/invite'], loginLimiter);

  // General API rate limit.
  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api', apiLimiter);

  // ---- Health check ----
  app.get('/health', (req, res) => res.json({ success: true, status: 'ok', env: env.NODE_ENV }));

  // ---- Routes ----
  app.use('/api/auth', authRoutes);
  app.use('/api/rooms', roomRoutes);
  app.use('/api/phone-rooms', phoneRoomRoutes);
  app.use('/api/credentials', credentialRoutes);
  app.use('/api/guest/rooms', messageRoutes);
  app.use('/api/guest/rooms', uploadRoutes);

  if (servesFrontend) {
    app.use(express.static(frontend, { index: false }));
    app.get(['/', '/my-room', '/chat/:roomCode', '/chat/:roomCode/room', '/admin', '/admin/login', '/admin/dashboard'],
      (_req, res) => res.set('Cache-Control', 'no-cache').sendFile(entry));
  }

  // ---- 404 + error handling ----
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = createApp;
