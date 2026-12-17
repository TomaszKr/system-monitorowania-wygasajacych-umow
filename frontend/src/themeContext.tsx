import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { applyTheme, DARK_QUERY, readStoredPref, resolveTheme, storePref, type Theme, type ThemePref } from './theme';

interface ThemeState {
  pref: ThemePref;
  theme: Theme;
  setPref: (p: ThemePref) => void;
}

const systemDark = () => typeof window !== 'undefined' && !!window.matchMedia?.(DARK_QUERY).matches;

const Ctx = createContext<ThemeState>({ pref: 'system', theme: 'light', setPref: () => {} });
export const useTheme = () => useContext(Ctx);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(readStoredPref);
  const [isSystemDark, setSystemDark] = useState(systemDark);
  const theme = resolveTheme(pref, isSystemDark);

  // Follow live OS changes (only matters in 'system' mode, but cheap to track always).
  useEffect(() => {
    const mq = window.matchMedia?.(DARK_QUERY);
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => applyTheme(document.documentElement, theme), [theme]);

  const setPref = useCallback((p: ThemePref) => {
    storePref(p);
    setPrefState(p);
  }, []);

  return <Ctx.Provider value={{ pref, theme, setPref }}>{children}</Ctx.Provider>;
}
