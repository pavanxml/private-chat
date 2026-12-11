const roomPresence = new Map();
const pendingNames = new Map();

const nameKey = (name) => name.trim().normalize('NFC');
const reservationKey = (roomId, name) => JSON.stringify([roomId, nameKey(name)]);

function roomNameTaken(roomId, name, sessionId) {
  const key = nameKey(name);
  const reservedBy = pendingNames.get(reservationKey(roomId, name));
  if (reservedBy && reservedBy !== sessionId) return true;
  for (const member of roomPresence.get(roomId)?.values() ?? []) {
    if (member.presenceId !== sessionId && nameKey(member.displayName) === key) return true;
  }
  return false;
}

function reserveRoomName(roomId, name, sessionId) {
  if (roomNameTaken(roomId, name, sessionId)) return null;
  const key = reservationKey(roomId, name);
  pendingNames.set(key, sessionId);
  return () => pendingNames.delete(key);
}

function removeRoomSocket(roomId, socketId) {
  const sockets = roomPresence.get(roomId);
  if (!sockets?.delete(socketId)) return false;
  if (!sockets.size) roomPresence.delete(roomId);
  return true;
}

module.exports = { roomPresence, roomNameTaken, reserveRoomName, removeRoomSocket };
