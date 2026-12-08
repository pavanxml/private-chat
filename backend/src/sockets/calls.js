const { randomUUID } = require('crypto');

const calls = new Map();
const kind = new Set(['audio', 'video']);
const endReasons = new Set(['declined', 'cancelled', 'ended', 'unavailable']);

function attachCalls(io, socket, roomChannel) {
  const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
  const other = (call) => socket.id === call.caller ? call.target : call.caller;
  const clear = (call) => {
    clearTimeout(call.timeout);
    calls.delete(call.caller);
    calls.delete(call.target);
  };
  const finish = (call, reason) => {
    clear(call);
    io.to(other(call)).emit('call:ended', { id: call.id, reason });
  };

  socket.on('call:start', (data, ack) => {
    const target = typeof data?.target === 'string' && io.sockets.sockets.get(data.target);
    if (!target || target.id === socket.id || !target.rooms.has(roomChannel) || !kind.has(data.mode)) {
      return reply(ack, { error: 'That participant is unavailable.' });
    }
    if (calls.has(socket.id) || calls.has(target.id)) return reply(ack, { error: 'A participant is already in a call.' });
    const call = { id: randomUUID(), caller: socket.id, target: target.id, mode: data.mode, accepted: false, recorders: new Set() };
    call.timeout = setTimeout(() => {
      clear(call);
      io.to([call.caller, call.target]).emit('call:ended', { id: call.id, reason: 'timeout' });
    }, 45000);
    call.timeout.unref();
    calls.set(socket.id, call);
    calls.set(target.id, call);
    reply(ack, { id: call.id });
    target.emit('call:incoming', { id: call.id, name: socket.user.displayName, mode: call.mode });
  });

  socket.on('call:accept', (data, ack) => {
    const call = calls.get(socket.id);
    if (!call || call.id !== data?.id || call.target !== socket.id || call.accepted) {
      return reply(ack, { error: 'This call is no longer available.' });
    }
    clearTimeout(call.timeout);
    call.accepted = true;
    reply(ack, { ok: true });
    io.to(call.caller).emit('call:accepted', { id: call.id });
  });

  socket.on('call:signal', (data) => {
    const call = calls.get(socket.id);
    if (!call?.accepted || call.id !== data?.id) return;
    const { description, candidate } = data;
    const type = socket.id === call.caller ? 'offer' : 'answer';
    if (description?.type === type && typeof description.sdp === 'string' && description.sdp.length < 65536) {
      io.to(other(call)).emit('call:signal', { id: call.id, description: { type, sdp: description.sdp } });
    } else if (typeof candidate?.candidate === 'string' && candidate.candidate.length < 2048) {
      const { sdpMid, sdpMLineIndex } = candidate;
      io.to(other(call)).emit('call:signal', {
        id: call.id,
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
    if (call?.id === data?.id) finish(call, endReasons.has(data.reason) ? data.reason : 'ended');
  });
  socket.on('call:recording', (data) => {
    const call = calls.get(socket.id);
    if (call?.mode !== 'video' || !call.accepted || call.id !== data?.id || typeof data.active !== 'boolean') return;
    if (call.recorders.has(socket.id) === data.active) return;
    if (data.active) call.recorders.add(socket.id);
    else call.recorders.delete(socket.id);
    io.to(other(call)).emit('call:recording', { id: call.id, active: data.active });
  });
  socket.once('disconnect', () => {
    const call = calls.get(socket.id);
    if (call) finish(call, 'unavailable');
  });
}

module.exports = attachCalls;
