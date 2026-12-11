const pool = require('../config/db');
const { AppError } = require('../middleware/errorHandler');
const { unlink } = require('node:fs/promises');
const path = require('node:path');
const logger = require('../utils/logger');
const { keepEditedMentions } = require('../utils/mentions');
const { joinReply, replyFields } = require('../utils/messageReplies');

const changedFields = `m.id, m.sender_name, m.socket_id, m.sender_session_id AS sender_presence_id, m.content, m.message_type,
                       m.file_url, m.file_name, m.file_size, m.created_at, m.edited_at, m.deleted_at, m.mentions, m.reply_to_id`;

async function editTextMessage(authorizedMessage, params, content) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [message] } = await client.query(
      `SELECT message.id, message.content, message.mentions ${authorizedMessage}
       AND message.message_type = 'text' AND message.deleted_at IS NULL
       FOR UPDATE OF message FOR SHARE OF room, credential`, params
    );
    if (!message) throw new AppError('This message is unavailable for that action.', 404);
    const mentions = keepEditedMentions(message.content, content, message.mentions);
    const result = await client.query(
      `WITH changed AS (UPDATE messages m SET content = $2, mentions = $3, edited_at = CASE
         WHEN m.content = $2 THEN m.edited_at ELSE clock_timestamp() END
       WHERE m.id = $1 RETURNING m.*)
       SELECT ${changedFields}, ${replyFields} FROM changed m ${joinReply}`,
      [message.id, content, mentions?.length ? JSON.stringify(mentions) : null]
    );
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/**
 * GET /api/rooms/:id/messages
 * Returns chat history for a room (available to admin and guests of that room).
 * Query: limit (default 100), before (message id cursor, optional)
 */
async function getRoomMessages(req, res, next) {
  try {
    const { id } = req.params;
    const limit = Math.min(parseInt(req.query.limit, 10) || 100, 500);
    const before = req.query.before ? parseInt(req.query.before, 10) : null;

    // Guests may only read messages from their own room.
    if (req.guest && String(req.guest.roomId) !== String(id)) {
      throw new AppError('You do not have access to this room.', 403);
    }

    const params = [id, req.guest?.sessionId ?? null];
    let query = `SELECT ${changedFields}, ${replyFields}, m.sender_session_id = $2 AS owned
                 FROM messages m ${joinReply} WHERE m.room_id = $1`;

    if (req.guest) {
      // The transcript excludes legacy presence notices before applying the history limit.
      query += ` AND NOT (m.message_type = 'system' AND m.content IN (
        m.sender_name || ' joined the chat.', m.sender_name || ' left the chat.'
      ))`;
    }

    if (before) {
      params.push(before);
      query += ` AND m.id < $${params.length}`;
    }

    params.push(limit);
    query += ` ORDER BY m.id DESC LIMIT $${params.length}`;

    const result = await pool.query(query, params);
    return res.set('Cache-Control', 'private, no-store').json({ success: true, data: result.rows.reverse() });
  } catch (err) {
    return next(err);
  }
}

async function changeMessage(req, res, next) {
  try {
    const { messageId } = req.params;
    if (!/^[1-9]\d{0,18}$/.test(messageId) || BigInt(messageId) > 9223372036854775807n) {
      throw new AppError('Invalid message.', 400);
    }
    const deleting = req.method === 'DELETE';
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    if (!deleting && (!content || content.length > 4000 || content.includes('\0'))) {
      throw new AppError('Enter a message between 1 and 4,000 characters.', 400);
    }

    const { roomId, sessionId, credentialId } = req.guest;
    const authorizedMessage = `FROM messages message
      JOIN chat_rooms room ON room.id = message.room_id
      JOIN temporary_credentials credential ON credential.room_id = room.id
      WHERE message.room_id = $1 AND message.sender_session_id = $2 AND message.id = $3
        AND credential.id = $4 AND credential.is_active AND room.status = 'open'
        AND (credential.expires_at IS NULL OR credential.expires_at > now())`;
    const params = [roomId, sessionId, messageId, credentialId];
    const result = deleting
      ? await pool.query(
        `WITH target AS (
           SELECT message.id, message.file_url ${authorizedMessage}
           AND message.message_type <> 'system'
           FOR UPDATE OF message FOR SHARE OF room, credential
         ), changed AS (
           UPDATE messages m SET content = '', mentions = NULL, reply_to_id = NULL, file_url = NULL, file_name = NULL, file_size = NULL,
             deleted_at = COALESCE(m.deleted_at, clock_timestamp())
           FROM target WHERE m.id = target.id
           RETURNING ${changedFields}, target.file_url AS removed_file
         ), removed_voice AS (
           DELETE FROM voice_notes WHERE message_id IN (SELECT id FROM changed)
         )
         SELECT * FROM changed`, params)
      : await editTextMessage(authorizedMessage, params, content);

    if (!result.rows.length) throw new AppError('This message is unavailable for that action.', 404);
    const { removed_file: removedFile, ...message } = result.rows[0];
    req.app.get('io')?.to(`room:${roomId}`).emit('message:changed', message);
    if (removedFile && /^\/uploads\/[a-f0-9]{16}(?:\.[a-z0-9]{1,10})?$/i.test(removedFile)) {
      void unlink(path.join(__dirname, '../../uploads', path.basename(removedFile))).catch((error) => {
        if (error.code !== 'ENOENT') logger.error('Could not remove deleted message attachment', error);
      });
    }
    return res.json({ success: true, data: { ...message, owned: true } });
  } catch (error) {
    return next(error);
  }
}

/** GET /api/rooms/:id/users — Admin (or guest of that room) views online users. */
async function getOnlineUsers(req, res, next) {
  try {
    const { id } = req.params;

    if (req.guest && String(req.guest.roomId) !== String(id)) {
      throw new AppError('You do not have access to this room.', 403);
    }

    const result = await pool.query(
      `SELECT id, display_name, socket_id, joined_at
       FROM active_users WHERE room_id = $1 ORDER BY joined_at ASC`,
      [id]
    );
    return res.json({ success: true, data: result.rows });
  } catch (err) {
    return next(err);
  }
}

/** DELETE /api/rooms/:id/users/:socketId — Admin force-removes a connected user. */
async function removeUser(req, res, next) {
  try {
    const { id, socketId } = req.params;
    const result = await pool.query(
      'DELETE FROM active_users WHERE room_id = $1 AND socket_id = $2 RETURNING id, display_name',
      [id, socketId]
    );
    if (result.rows.length === 0) throw new AppError('User not found or already disconnected.', 404);

    // The actual socket disconnect is triggered via the io instance attached to the app.
    const io = req.app.get('io');
    if (io) {
      io.to(socketId).emit('force_disconnect', { reason: 'Removed by admin.' });
      io.sockets.sockets.get(socketId)?.disconnect(true);
    }

    return res.json({ success: true, message: `${result.rows[0].display_name} was removed.` });
  } catch (err) {
    return next(err);
  }
}

module.exports = { getRoomMessages, getOnlineUsers, removeUser, changeMessage };
