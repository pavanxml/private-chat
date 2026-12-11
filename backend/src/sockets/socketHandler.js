const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const env = require('../config/env');
const logger = require('../utils/logger');

const { roomPresence, roomNameTaken, reserveRoomName, removeRoomSocket } = require('./presence');
const attachCalls = require('./calls');
const { guestSessionId } = require('../middleware/auth');
const { notifyRoom } = require('../controllers/pushController');
const { normalizeDisplayName, displayNameError, displayNameInUse } = require('../utils/displayName');
const { roomMentions } = require('../utils/mentions');
const { joinReply, replyFields, parseReplyId } = require('../utils/messageReplies');

function broadcastPresence(io, roomChannel, roomId) {
  const members = Array.from(roomPresence.get(roomId) || [], ([id, user]) => ({
    id, name: user.displayName, presenceId: user.presenceId,
  }));
  io.to(roomChannel).emit('presence:update', { onlineUsers: members.map(({ name }) => name), count: members.length, members });
}

function getRoomSockets(roomId) {
  if (!roomPresence.has(roomId)) roomPresence.set(roomId, new Map());
  return roomPresence.get(roomId);
}

function authenticateSocket(socket, next) {
  try {
    const token = socket.handshake.auth?.token || socket.handshake.query?.token;
    if (!token) return next(new Error('Authentication token required.'));

    const payload = jwt.verify(token, env.JWT_SECRET);
    if (payload.role !== 'guest') return next(new Error('Only room guests may connect via socket.'));

    socket.data.guestToken = token;
    socket.user = {
      roomId: payload.roomId,
      roomCode: payload.roomCode,
      username: payload.username,
      displayName: payload.displayName ?? payload.username,
      credentialId: payload.sub,
      expires: payload.exp,
      sessionId: guestSessionId(token),
    };
    return next();
  } catch (err) {
    return next(new Error('Invalid or expired token.'));
  }
}

function initSocket(io) {
  const renamingSessions = new Set();
  io.use(authenticateSocket);

  io.on('connection', async (socket) => {
    const { roomId, roomCode, username, credentialId, expires, sessionId } = socket.user;
    const roomChannel = `room:${roomId}`;

    try {
      // Verify the room still exists and is open before allowing the join.
      const roomResult = await pool.query(
        `SELECT r.status, profile.display_name FROM chat_rooms r
         JOIN temporary_credentials c ON c.room_id = r.id
         LEFT JOIN room_guest_profiles profile ON profile.session_id = $3 AND profile.room_id = r.id
         WHERE r.id = $1 AND c.id = $2 AND c.is_active AND (c.expires_at IS NULL OR c.expires_at > now())`,
        [roomId, credentialId, sessionId]
      );
      if (!socket.connected) return;
      if (roomResult.rows.length === 0 || roomResult.rows[0].status === 'closed') {
        socket.emit('error_message', { message: 'This chat room is no longer available.' });
        socket.disconnect(true);
        return;
      }

      socket.user.displayName = roomResult.rows[0].display_name ?? socket.user.displayName;
      if (roomNameTaken(roomId, socket.user.displayName, sessionId)) {
        socket.emit('error_message', { message: displayNameInUse });
        socket.disconnect(true);
        return;
      }
      socket.join(roomChannel);
      getRoomSockets(roomId).set(socket.id, { displayName: socket.user.displayName, presenceId: sessionId, typing: false });

      await pool.query(
        `INSERT INTO active_users (room_id, display_name, socket_id) VALUES ($1, $2, $3)
         ON CONFLICT (socket_id) DO NOTHING`,
        [roomId, socket.user.displayName, socket.id]
      );

      if (!socket.connected) {
        if (removeRoomSocket(roomId, socket.id)) broadcastPresence(io, roomChannel, roomId);
        await pool.query('DELETE FROM active_users WHERE socket_id = $1', [socket.id]);
        return;
      }
      logger.info(`Socket connected: ${username} joined room ${roomCode}`, { socketId: socket.id });
    } catch (err) {
      logger.error('Error during socket connection setup', err);
      if (removeRoomSocket(roomId, socket.id)) broadcastPresence(io, roomChannel, roomId);
      socket.emit('error_message', { message: 'Failed to join chat room.' });
      socket.disconnect(true);
      return;
    }

    attachCalls(io, socket, roomChannel);
    const expiresTimer = setTimeout(() => {
      socket.emit('force_disconnect', { reason: 'Your room session expired. Join again to continue.' });
      socket.disconnect(true);
    }, Math.max(0, Math.min(2147483647, expires * 1000 - Date.now())));
    expiresTimer.unref();
    socket.once('disconnect', () => clearTimeout(expiresTimer));
    const ready = () => socket.emit('room:ready', {
      calls: true, voice: true, attachments: true, messageActions: true, profileNames: true, mentions: true, replies: true,
      iceServers: env.WEBRTC_ICE_SERVERS,
    });
    socket.on('room:status', ready);
    broadcastPresence(io, roomChannel, roomId);
    ready();

    socket.on('profile:rename', async (payload, ack) => {
      if (typeof ack !== 'function') return;
      const name = normalizeDisplayName(payload?.name);
      if (!name) return ack({ success: false, message: displayNameError });
      if (renamingSessions.has(sessionId)) {
        return ack({ success: false, message: 'A name change is already in progress. Try again.' });
      }
      if (name === socket.user.displayName) return ack({ success: true });
      const releaseName = reserveRoomName(roomId, name, sessionId);
      if (!releaseName) return ack({ success: false, message: displayNameInUse });
      renamingSessions.add(sessionId);
      try {
        await pool.query('DELETE FROM room_guest_profiles WHERE expires_at <= NOW()');
        const sockets = Array.from(io.sockets.adapter.rooms.get(roomChannel) ?? [], (id) => io.sockets.sockets.get(id))
          .filter((member) => member?.user.sessionId === sessionId);
        const { rowCount } = await pool.query(
          `WITH saved AS (
             INSERT INTO room_guest_profiles (session_id, room_id, display_name, expires_at)
             SELECT $3, room.id, $4, to_timestamp($5)
             FROM chat_rooms room JOIN temporary_credentials cred ON cred.room_id = room.id
             WHERE room.id = $1 AND room.status = 'open' AND cred.id = $2 AND cred.is_active
               AND (cred.expires_at IS NULL OR cred.expires_at > NOW()) AND to_timestamp($5) > NOW()
             FOR SHARE OF room, cred
             ON CONFLICT (session_id) DO UPDATE SET display_name = EXCLUDED.display_name
             RETURNING display_name
           ), presence AS (
             UPDATE active_users SET display_name = saved.display_name FROM saved
             WHERE room_id = $1 AND socket_id = ANY($6::text[])
           ) SELECT display_name FROM saved`,
          [roomId, credentialId, sessionId, name, expires, sockets.map(({ id }) => id)]
        );
        if (!rowCount) return ack({ success: false, message: 'This room session is no longer available.' });
        for (const member of sockets) {
          const presence = roomPresence.get(roomId)?.get(member.id);
          if (!presence) continue;
          const previousName = member.user.displayName;
          member.user.displayName = name;
          presence.displayName = name;
          if (presence.typing) {
            member.to(roomChannel).emit('typing:update', { id: member.id, username: previousName, typing: false });
            member.to(roomChannel).emit('typing:update', { id: member.id, username: name, typing: true });
          }
        }
        broadcastPresence(io, roomChannel, roomId);
        ack({ success: true });
      } catch (error) {
        logger.error('Could not save room profile name', error);
        ack({ success: false, message: 'Could not save your display name. Try again.' });
      } finally {
        renamingSessions.delete(sessionId);
        releaseName();
      }
    });

    // ---- Chat message ----
    socket.on('message:send', async (payload, ack) => {
      try {
        const content = (payload?.content || '').toString().trim().slice(0, 4000);
        if (!content) {
          if (ack) ack({ success: false, message: 'Message cannot be empty.' });
          return;
        }

        const mentions = roomMentions(content, payload?.mentions, roomPresence.get(roomId), sessionId);
        const replyTo = parseReplyId(payload?.replyTo);
        if (payload?.replyTo != null && !replyTo) {
          if (ack) ack({ success: false, message: 'The original message is unavailable.' });
          return;
        }
        const result = await pool.query(
          `WITH sent AS (
             INSERT INTO messages (room_id, sender_name, socket_id, content, message_type, sender_session_id, mentions, reply_to_id)
             SELECT $1, $2, $3, $4, 'text', $5, $6, $7
             WHERE $7::bigint IS NULL OR EXISTS (
               SELECT 1 FROM messages WHERE id = $7 AND room_id = $1 AND deleted_at IS NULL AND message_type <> 'system'
             )
             RETURNING *
           )
           SELECT m.id, m.sender_name, m.socket_id, m.sender_session_id AS sender_presence_id,
             m.content, m.message_type, m.created_at, m.mentions, m.reply_to_id, ${replyFields}
           FROM sent m ${joinReply}`,
          [roomId, socket.user.displayName, socket.id, content, sessionId, mentions.length ? JSON.stringify(mentions) : null, replyTo]
        );
        if (!result.rows.length) {
          if (ack) ack({ success: false, message: 'The original message is unavailable.' });
          return;
        }

        io.to(roomChannel).emit('message:new', result.rows[0]);
        if (ack) ack({ success: true, data: { ...result.rows[0], owned: true } });
        void notifyRoom(roomId, sessionId, result.rows[0].id);
      } catch (err) {
        logger.error('Error sending message', err);
        if (ack) ack({ success: false, message: 'Failed to send message.' });
      }
    });

    // ---- Typing indicator ----
    socket.on('typing:start', () => {
      const presence = getRoomSockets(roomId);
      const entry = presence.get(socket.id);
      if (entry) entry.typing = true;
      socket.to(roomChannel).emit('typing:update', { id: socket.id, username: socket.user.displayName, typing: true });
    });

    socket.on('typing:stop', () => {
      const presence = getRoomSockets(roomId);
      const entry = presence.get(socket.id);
      if (entry) entry.typing = false;
      socket.to(roomChannel).emit('typing:update', { id: socket.id, username: socket.user.displayName, typing: false });
    });

    // ---- Disconnect / cleanup ----
    socket.on('disconnect', async () => {
      try {
        removeRoomSocket(roomId, socket.id);
        socket.to(roomChannel).emit('typing:update', { id: socket.id, username: socket.user.displayName, typing: false });
        broadcastPresence(io, roomChannel, roomId);

        await pool.query('DELETE FROM active_users WHERE socket_id = $1', [socket.id]);

        logger.info(`Socket disconnected: ${username} left room ${roomCode}`, { socketId: socket.id });
      } catch (err) {
        logger.error('Error during socket disconnect cleanup', err);
      }
    });
  });

  // Allows the admin's REST API (e.g. room close/delete) to broadcast to guests.
  return {
    broadcastRoomClosed(roomId) {
      io.to(`room:${roomId}`).emit('room:closed', { message: 'This chat room has been closed by the admin.' });
      io.in(`room:${roomId}`).disconnectSockets(true);
      roomPresence.delete(roomId);
    },
    broadcastHistoryCleared(roomId) {
      io.to(`room:${roomId}`).emit('history:cleared');
    },
  };
}

module.exports = initSocket;
