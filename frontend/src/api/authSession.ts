interface AdminSession {
  role: 'admin';
  token: string;
  username: string;
}

export interface GuestSession {
  role: 'guest';
  token: string;
  username: string;
  displayName?: string;
  roomId: number;
  roomCode: string;
  roomName: string;
  ownerAccess?: boolean;
}

export type Session = AdminSession | GuestSession | null;

const sessionKey = 'pc_session';
const legacyTokenKey = 'pc_token';
let current: Session | undefined;

export function writeAuthSession(session: Session) {
  current = session;
  try {
    if (session) sessionStorage.setItem(sessionKey, JSON.stringify(session));
    else sessionStorage.removeItem(sessionKey);
    localStorage.removeItem(sessionKey);
    localStorage.removeItem(legacyTokenKey);
  } catch {
    // Keep the current tab usable when browser storage is unavailable.
  }
}

export function readAuthSession(): Session {
  if (current !== undefined) return current;
  try {
    const saved = sessionStorage.getItem(sessionKey);
    if (saved) {
      current = JSON.parse(saved) as Session;
    } else {
      const legacy = localStorage.getItem(sessionKey);
      const token = localStorage.getItem(legacyTokenKey);
      current = legacy && token ? { ...JSON.parse(legacy), token } : null;
      if (current) writeAuthSession(current);
    }
  } catch {
    current = null;
  }
  return current ?? null;
}
