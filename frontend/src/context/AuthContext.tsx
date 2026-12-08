import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { readAuthSession, writeAuthSession, type GuestSession, type Session } from '@/api/authSession';

interface AuthContextValue {
  session: Session;
  isAdmin: boolean;
  isGuest: boolean;
  loginAdmin: (token: string, username: string) => void;
  loginGuest: (params: Omit<GuestSession, 'role'>) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session>(readAuthSession);

  const persist = useCallback((next: Session) => {
    writeAuthSession(next);
    setSession(next);
  }, []);

  const loginAdmin = useCallback(
    (token: string, username: string) => {
      persist({ role: 'admin', token, username });
    },
    [persist]
  );

  const loginGuest = useCallback(
    (params: Omit<GuestSession, 'role'>) => {
      persist({ role: 'guest', ...params });
    },
    [persist]
  );

  const logout = useCallback(() => {
    persist(null);
  }, [persist]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      isAdmin: session?.role === 'admin',
      isGuest: session?.role === 'guest',
      loginAdmin,
      loginGuest,
      logout,
    }),
    [session, loginAdmin, loginGuest, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
