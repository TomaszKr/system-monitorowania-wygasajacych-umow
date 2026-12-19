import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, removeLegacyToken } from './api';
import type { User } from './types';

interface AuthState {
  user: User | null;
  loading: boolean;
  signIn: (user: User) => void;
  signOut: () => Promise<void>;
}
const Ctx = createContext<AuthState>({ user: null, loading: true, signIn: () => {}, signOut: async () => {} });
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  // The session cookie is HttpOnly, so JS cannot tell whether it exists: always ask the server.
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    removeLegacyToken();
    api.get<User>('/auth/me').then((r) => setUser(r.data)).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);

  const signIn = useCallback((u: User) => setUser(u), []);
  /** Clears the cookie on the server first; otherwise a reload would sign the user straight back in. */
  const signOut = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* network error: still drop the local state */
    } finally {
      setUser(null);
    }
  }, []);

  return <Ctx.Provider value={{ user, loading, signIn, signOut }}>{children}</Ctx.Provider>;
}
