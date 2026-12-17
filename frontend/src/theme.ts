/** Theme preference chosen by the user; 'system' follows prefers-color-scheme. */
export type ThemePref = 'light' | 'dark' | 'system';
export type Theme = 'light' | 'dark';

/** localStorage key. Keep in sync with public/theme-init.js (runs before React to avoid a flash). */
export const THEME_KEY = 'theme';
export const DARK_QUERY = '(prefers-color-scheme: dark)';

export const THEME_OPTIONS: { value: ThemePref; label: string }[] = [
  { value: 'light', label: 'Jasny' },
  { value: 'dark', label: 'Ciemny' },
  { value: 'system', label: 'Systemowy' },
];

export function parseThemePref(raw: string | null | undefined): ThemePref {
  return raw === 'light' || raw === 'dark' ? raw : 'system';
}

export function resolveTheme(pref: ThemePref, systemDark: boolean): Theme {
  if (pref === 'system') return systemDark ? 'dark' : 'light';
  return pref;
}

/** Applies the resolved theme to <html> (class used by Tailwind's `dark:` variant and CSS tokens). */
export function applyTheme(root: HTMLElement, theme: Theme): void {
  root.classList.toggle('dark', theme === 'dark');
  root.dataset.theme = theme;
  // Mobile browser chrome follows the app's theme, not only the OS one (index.html has per-media defaults).
  root.ownerDocument.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.setAttribute('content', THEME_COLOR[theme]);
    m.removeAttribute('media');
  });
}

/** Header surface colour per theme (matches --color-surface in index.css). */
export const THEME_COLOR: Record<Theme, string> = { light: '#ffffff', dark: '#0f172a' };

export function readStoredPref(): ThemePref {
  try {
    return parseThemePref(localStorage.getItem(THEME_KEY));
  } catch {
    return 'system'; // storage blocked (privacy mode): fall back to the system setting
  }
}

export function storePref(pref: ThemePref): void {
  try {
    if (pref === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* storage blocked: the choice simply won't persist */
  }
}
