const pool = require('../config/db');
const { notifyRoom } = require('./pushController');
const { extractToken } = require('../middleware/auth');
const { AppError } = require('../middleware/errorHandler');

const voiceTypes = new Set(['audio/webm', 'audio/mp4', 'audio/ogg']);

function voiceFormat(file) {
  const { buffer, mimetype } = file;
  const signature = buffer.subarray(0, 4).toString('hex');
  if (mimetype === 'audio/webm' && signature === '1a45dfa3') return mimetype;
  if (mimetype === 'audio/ogg' && buffer.subarray(0, 4).toString('ascii') === 'OggS') return mimetype;
  if (mimetype === 'audio/mp4' && buffer.subarray(4, 8).toString('ascii') === 'ftyp') return mimetype;
  throw new AppError('Unsupported voice recording.', 415);
}

async function sendVoice(req, res, next) {
  try {
    if (!req.file || !voiceTypes.has(req.file.mimetype)) throw new AppError('Attach an audio recording.', 400);
    const mime = voiceFormat(req.file);
    const { roomId } = req.guest;
    const io = req.app.get('io');
    const socket = io?.sockets.sockets.get(req.body.socketId);
    if (!socket?.rooms.has(`room:${roomId}`) || socket.data.guestToken !== extractToken(req)) {
      throw new AppError('Reconnect to the room before sending a voice message.', 409);
    }
    const result = await pool.query(
      `WITH message AS (
        INSERT INTO messages (room_id, sender_name, socket_id, content, message_type, sender_session_id)
        SELECT id, $2, $3, 'Voice message', 'voice', $6
        FROM chat_rooms WHERE id = $1 AND status = 'open' FOR SHARE
        RETURNING id, sender_name, socket_id, sender_session_id AS sender_presence_id, content, message_type, created_at
      ), voice AS (
        INSERT INTO voice_notes (message_id, mime_type, audio)
        SELECT id, $4, $5 FROM message RETURNING message_id
      )
      SELECT message.* FROM message JOIN voice ON voice.message_id = message.id`,
      [roomId, socket.user.displayName, socket.id, mime, req.file.buffer, req.guest.sessionId]
    );
    const message = result.rows[0];
    if (!message) throw new AppError('This room is no longer open.', 409);
    io.to(`room:${roomId}`).emit('message:new', message);
    void notifyRoom(roomId, req.guest.sessionId, message.id);
    return res.status(201).json({ success: true, data: { ...message, owned: true } });
  } catch (error) {
    return next(error);
  }
}

async function getVoice(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT mime_type, audio FROM voice_notes
       JOIN messages ON messages.id = voice_notes.message_id
       WHERE voice_notes.message_id = $1 AND messages.room_id = $2`,
      [req.params.messageId, req.guest.roomId]
    );
    const note = rows[0];
    if (!note) throw new AppError('Voice message is unavailable.', 404);
    res.set('Cache-Control', 'private, no-store').type(note.mime_type).send(note.audio);
  } catch (error) {
    next(error);
  }
}

async function requireRoomAccess(req, _res, next) {
  if (String(req.guest.roomId) !== req.params.id) return next(new AppError('You do not have access to this room.', 403));
  try {
    const { rows } = await pool.query(
      `SELECT 1 FROM temporary_credentials c JOIN chat_rooms r ON r.id = c.room_id
       WHERE c.room_id = $1 AND c.id = $2 AND r.status = 'open' AND c.is_active
       AND (c.expires_at IS NULL OR c.expires_at > now())`, [req.guest.roomId, req.guest.credentialId]
    );
    return next(rows.length ? undefined : new AppError('This room session is no longer available.', 403));
  } catch (error) { return next(error); }
}

module.exports = { sendVoice, getVoice, requireRoomAccess };
