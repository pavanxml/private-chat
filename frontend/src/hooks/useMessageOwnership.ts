import { useEffect, useState } from 'react';

type SocketOwners = Record<string, boolean>;

function readOwners(key: string): SocketOwners {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      return Object.fromEntries(Object.entries(saved).filter(([, own]) => typeof own === 'boolean'));
    }
  } catch {
    // Ownership can still be tracked while the room is open.
  }
  return {};
}

export function useMessageOwnership(
  roomId: number,
  username: string,
  socketId: string | undefined,
  members: { id: string; name: string }[],
) {
  const key = `pc_message_owners:${roomId}:${username}`;
  const [owners, setOwners] = useState(() => readOwners(key));

  useEffect(() => {
    if (!socketId) return;
    const current = readOwners(key);
    const seen: SocketOwners = { [socketId]: true };
    for (const member of members) {
      if (member.id && member.id !== socketId && member.name === username && !current[member.id]) {
        seen[member.id] = false;
      }
    }
    const updated = Object.fromEntries(Object.entries({ ...owners, ...current, ...seen }).slice(-150));
    if (JSON.stringify(updated) === JSON.stringify(owners)) return;
    setOwners(updated);
    try { localStorage.setItem(key, JSON.stringify(updated)); } catch { /* Keep the current room working. */ }
  }, [key, members, owners, socketId, username]);

  return (sender: string, messageSocketId?: string | null) => {
    if (messageSocketId && messageSocketId === socketId) return true;
    if (sender !== username) return false;
    if (!messageSocketId) return true;
    return owners[messageSocketId] ?? !members.some((member) => member.id === messageSocketId);
  };
}
