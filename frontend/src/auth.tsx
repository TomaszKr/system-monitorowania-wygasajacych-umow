import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, removeLegacyToken } from './api';
import { setSessionDeadline, setSessionEndReason } from './session';
import type { User } from './types';

/** Why the last session ended: shown on the login screen ("expired" = idle timeout). */
export type EndReason = 'logout' | 'expired';

interface AuthState {
  user: User | null;
  loading: boolean;
  endReason: EndReason | null;
  signIn: (user: User) => void;
  signOut: (reason?: EndReason) => Promise<void>;
}
const Ctx = createContext<AuthState>({ user: null, loading: true, endReason: null, signIn: () => {}, signOut: async () => {} });
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [endReason, setEndReason] = useState<EndReason | null>(null);
  // The session cookie is HttpOnly, so JS cannot tell whether it exists: always ask the server.
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    removeLegacyToken();
    api.get<User>('/auth/me').then((r) => setUser(r.data)).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);

  const signIn = useCallback((u: User) => {
    setSessionEndReason(null);
    setEndReason(null);
    setUser(u);
  }, []);
  /** Clears the cookie on the server first; otherwise a reload would sign the user straight back in. */
  const signOut = useCallback(async (reason: EndReason = 'logout') => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* network error: still drop the local state */
    } finally {
      // Clearing the shared deadline makes other tabs re-check the (now cleared) session at once;
      // the reason is stored first, so they show "expired" only when the session really timed out.
      setSessionEndReason(reason);
      setSessionDeadline(null);
      setEndReason(reason);
      setUser(null);
    }
  }, []);

  return <Ctx.Provider value={{ user, loading, endReason, signIn, signOut }}>{children}</Ctx.Provider>;
}
