const { unlink } = require('node:fs/promises');
const { notifyRoom } = require('./pushController');
const { extractToken } = require('../middleware/auth');
const pool = require('../config/db');
const { AppError } = require('../middleware/errorHandler');

/**
 * POST /api/guest/rooms/:id/upload
 * Uploads a file (image or attachment) and stores a message record.
 * Guests may only upload to their own room.
 */
async function uploadFile(req, res, next) {
  let saved = false;
  try {
    const { id } = req.params;

    if (!req.guest || String(req.guest.roomId) !== String(id)) {
      throw new AppError('You do not have access to this room.', 403);
    }

    if (!req.file) {
      throw new AppError('No file provided.', 400);
    }

    const { originalname, mimetype, size, filename } = req.file;
    const isImage = mimetype.startsWith('image/');
    const messageType = isImage ? 'image' : 'file';
    const fileUrl = `/uploads/${filename}`;

    const io = req.app.get('io');
    const socket = io?.sockets.sockets.get(req.body.socketId);
    const socketId = socket?.data.guestToken === extractToken(req) ? socket.id : null;
    const result = await pool.query(
      `INSERT INTO messages (room_id, sender_name, content, message_type, file_url, file_name, file_size, socket_id, sender_session_id)
       VALUES ($1, COALESCE((SELECT display_name FROM room_guest_profiles WHERE session_id = $9 AND room_id = $1), $2),
               $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, sender_name, socket_id, sender_session_id AS sender_presence_id, content, message_type,
                 file_url, file_name, file_size, created_at`,
      [
        req.guest.roomId,
        req.guest.displayName,
        isImage ? `📷 ${originalname}` : `📎 ${originalname}`,
        messageType,
        fileUrl,
        originalname,
        size,
        socketId,
        req.guest.sessionId,
      ]
    );

    const message = result.rows[0];

    // Broadcast via Socket.IO to the room
    saved = true;
    if (io) {
      io.to(`room:${req.guest.roomId}`).emit('message:new', message);
    }

    void notifyRoom(req.guest.roomId, req.guest.sessionId, message.id);
    return res.status(201).json({ success: true, data: { ...message, owned: true } });
  } catch (err) {
    if (!saved && req.file) await unlink(req.file.path).catch(() => {});
    return next(err);
  }
}

module.exports = { uploadFile };
