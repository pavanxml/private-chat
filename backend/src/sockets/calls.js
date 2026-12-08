const { randomUUID } = require('crypto');

const calls = new Map();
const callsById = new Map();
const kind = new Set(['audio', 'video']);
const endReasons = new Set(['declined', 'cancelled', 'ended', 'unavailable']);
const resumeWindow = 45000;
const validKey = (key) => typeof key === 'string' && /^[a-f0-9-]{36}$/.test(key);

function participant(socket, key) {
  return { socketId: socket.id, sessionId: socket.user.sessionId, name: socket.user.displayName, key, ready: false };
}

function attachCalls(io, socket, roomChannel) {
  const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
  const own = (call) => socket.id === call.caller.socketId ? call.caller : call.target;
  const other = (call) => own(call) === call.caller ? call.target : call.caller;
  const resumable = (call) => call.accepted && call.mode === 'video' && call.caller.key && call.target.key;
  const send = (member, event, payload) => {
    if (member.socketId) io.to(member.socketId).emit(event, payload);
  };
  const finish = (call, reason, except) => {
    clearTimeout(call.timeout);
    callsById.delete(call.id);
    for (const member of [call.caller, call.target]) {
      if (member.socketId) calls.delete(member.socketId);
      if (member !== except) send(member, 'call:ended', { id: call.id, reason });
    }
  };

  const announceReconnect = (call, event) => {
    for (const [self, peer] of [[call.caller, call.target], [call.target, call.caller]]) {
      const name = io.sockets.sockets.get(peer.socketId)?.user.displayName ?? peer.name;
      send(self, event, { id: call.id, name, mode: call.mode, version: call.version, startedAt: call.startedAt });
    }
  };
  const pause = (call) => {
    call.version += 1;
    call.caller.ready = false;
    call.target.ready = false;
    call.recorders.clear();
    if (!call.timeout) {
      call.timeout = setTimeout(() => finish(call, 'unavailable'), resumeWindow);
      call.timeout.unref();
    }
    announceReconnect(call, 'call:reconnecting');
  };

  socket.on('call:start', (data, ack) => {
    const target = typeof data?.target === 'string' && io.sockets.sockets.get(data.target);
    if (!target || target.id === socket.id || !target.rooms.has(roomChannel) || !kind.has(data.mode)) {
      return reply(ack, { error: 'That participant is unavailable.' });
    }
    if (calls.has(socket.id) || calls.has(target.id)) return reply(ack, { error: 'A participant is already in a call.' });
    const call = {
      id: randomUUID(),
      roomChannel,
      caller: participant(socket, data.mode === 'video' && validKey(data.resumeKey) ? data.resumeKey : undefined),
      target: participant(target),
      mode: data.mode,
      accepted: false,
      version: 0,
      recorders: new Set(),
    };
    call.timeout = setTimeout(() => finish(call, 'timeout'), 45000);
    call.timeout.unref();
    calls.set(socket.id, call);
    calls.set(target.id, call);
    callsById.set(call.id, call);
    reply(ack, { id: call.id });
    target.emit('call:incoming', { id: call.id, name: socket.user.displayName, mode: call.mode });
  });

  socket.on('call:accept', (data, ack) => {
    const call = calls.get(socket.id);
    if (!call || call.id !== data?.id || call.target.socketId !== socket.id || call.accepted) {
      return reply(ack, { error: 'This call is no longer available.' });
    }
    clearTimeout(call.timeout);
    call.timeout = undefined;
    call.accepted = true;
    call.startedAt = Date.now();
    if (validKey(data.resumeKey)) call.target.key = data.resumeKey;
    const status = { id: call.id, startedAt: call.startedAt, resumable: Boolean(resumable(call)) };
    reply(ack, { ...status, ok: true });
    send(call.caller, 'call:accepted', status);
  });

  socket.on('call:resume', (data, ack) => {
    const call = typeof data?.id === 'string' && callsById.get(data.id);
    const existing = calls.get(socket.id);
    const seat = call && resumable(call) && call.roomChannel === roomChannel &&
      [call.caller, call.target].find((member) => member.sessionId === socket.user.sessionId && member.key === data.key);
    if (!seat || (existing && (existing !== call || seat.socketId !== socket.id))) {
      return reply(ack, { error: 'The video call could not be rejoined.' });
    }
    if (data.end === true) {
      finish(call, 'ended', seat);
      return reply(ack, { ok: true });
    }
    if (seat.socketId === socket.id) return reply(ack, { ok: true });

    const previousSocketId = seat.socketId;
    if (previousSocketId) {
      calls.delete(previousSocketId);
      send(seat, 'call:ended', { id: call.id, reason: 'replaced' });
    }
    seat.socketId = socket.id;
    calls.set(socket.id, call);
    if (previousSocketId || !call.timeout) pause(call);
    else announceReconnect(call, 'call:reconnecting');
    if (call.caller.socketId && call.target.socketId) announceReconnect(call, 'call:restore');
    reply(ack, { ok: true });
  });

  socket.on('call:ready', (data) => {
    const call = calls.get(socket.id);
    if (!call?.timeout || !call.version || !call.accepted || call.id !== data?.id || call.version !== data?.version) return;
    own(call).ready = true;
    if (!call.caller.ready || !call.target.ready) return;
    clearTimeout(call.timeout);
    call.timeout = undefined;
    send(call.caller, 'call:restart', { id: call.id, version: call.version });
  });

  socket.on('call:signal', (data) => {
    const call = calls.get(socket.id);
    if (!call?.accepted || call.timeout || call.id !== data?.id || call.version !== (data.version ?? 0)) return;
    const { description, candidate } = data;
    const type = own(call) === call.caller ? 'offer' : 'answer';
    if (description?.type === type && typeof description.sdp === 'string' && description.sdp.length < 65536) {
      send(other(call), 'call:signal', { id: call.id, version: call.version, description: { type, sdp: description.sdp } });
    } else if (typeof candidate?.candidate === 'string' && candidate.candidate.length < 2048) {
      const { sdpMid, sdpMLineIndex } = candidate;
      send(other(call), 'call:signal', {
        id: call.id,
        version: call.version,
        candidate: {
          candidate: candidate.candidate,
          sdpMid: typeof sdpMid === 'string' ? sdpMid.slice(0, 32) : null,
          sdpMLineIndex: Number.isInteger(sdpMLineIndex) ? sdpMLineIndex : null,
        },
      });
    }
  });

  socket.on('call:end', (data) => {
    const call = calls.get(socket.id);
    if (call?.id === data?.id) finish(call, endReasons.has(data.reason) ? data.reason : 'ended', own(call));
  });
  socket.on('call:recording', (data) => {
    const call = calls.get(socket.id);
    if (call?.mode !== 'video' || !call.accepted || call.timeout || call.id !== data?.id || typeof data.active !== 'boolean') return;
    if (call.recorders.has(socket.id) === data.active) return;
    if (data.active) call.recorders.add(socket.id);
    else call.recorders.delete(socket.id);
    send(other(call), 'call:recording', { id: call.id, active: data.active });
  });
  socket.once('disconnect', (reason) => {
    const call = calls.get(socket.id);
    if (!call) return;
    const seat = own(call);
    if (!resumable(call) || reason === 'server namespace disconnect' || reason === 'client namespace disconnect') {
      finish(call, 'unavailable', seat);
      return;
    }
    calls.delete(socket.id);
    seat.socketId = undefined;
    pause(call);
  });
}

module.exports = attachCalls;
