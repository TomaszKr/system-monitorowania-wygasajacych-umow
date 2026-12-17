import type { ReactNode } from 'react';
import { THEME_OPTIONS, type ThemePref } from '../theme';
import { useTheme } from '../themeContext';

const ICONS: Record<ThemePref, ReactNode> = {
  light: (
    <path d="M12 4V2m0 20v-2m8-8h2M2 12h2m13.66-5.66 1.41-1.41M4.93 19.07l1.41-1.41m0-11.32L4.93 4.93m14.14 14.14-1.41-1.41M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z" />
  ),
  dark: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />,
  system: <path d="M3 5h18v11H3zM8 20h8m-4-4v4" />,
};

/**
 * Native radio group (keyboard arrows, screen-reader semantics for free) styled as a segmented control.
 * Labels are visually hidden on narrow screens but always available to assistive tech and as tooltips.
 */
export function ThemeSwitcher({ showLabels = false }: { showLabels?: boolean }) {
  const { pref, setPref } = useTheme();
  return (
    <fieldset className="flex shrink-0">
      <legend className="sr-only">Motyw</legend>
      <div className="flex rounded-lg bg-surface-2 p-0.5 ring-1 ring-border">
        {THEME_OPTIONS.map((o) => (
          <label
            key={o.value}
            title={`Motyw: ${o.label}`}
            className="relative flex min-h-10 min-w-10 cursor-pointer items-center justify-center gap-1.5 rounded-md px-2 text-sm text-muted has-checked:bg-surface has-checked:text-fg has-checked:shadow-sm has-checked:ring-1 has-checked:ring-field has-focus-visible:outline-3 has-focus-visible:outline-offset-1 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name="theme"
              value={o.value}
              checked={pref === o.value}
              onChange={() => setPref(o.value)}
              className="sr-only"
              data-testid={`theme-${o.value}`}
            />
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 fill-none stroke-current" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              {ICONS[o.value]}
            </svg>
            <span className={showLabels ? 'sr-only sm:not-sr-only' : 'sr-only'}>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
