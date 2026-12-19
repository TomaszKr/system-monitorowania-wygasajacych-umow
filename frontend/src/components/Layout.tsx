import type { ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { SessionTimer } from './SessionTimer';
import { ThemeSwitcher } from './ThemeSwitcher';

const ITEMS: { to: string; label: string; icon: ReactNode }[] = [
  { to: '/dashboard', label: 'Dashboard', icon: <path d="M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z" /> },
  { to: '/contracts', label: 'Umowy', icon: <path d="M6 2h9l5 5v15H6zM14 2v6h6M9 13h8M9 17h8" /> },
  { to: '/settings', label: 'Ustawienia', icon: <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-2.9-1.2l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 13.9H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.2-2.9l-.1-.1A2 2 0 1 1 7 4.1l.1.1a1.7 1.7 0 0 0 2.9-1.2V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.1a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /> },
];

/* Mobile-first: on phones the navigation is a bottom tab bar (thumb reach, 56 px targets);
   from `md` it moves into the header as horizontal links. One <nav> element in both cases. */
const link = ({ isActive }: { isActive: boolean }) =>
  [
    'flex flex-1 flex-col items-center justify-center gap-0.5 rounded-md px-2 py-1.5 text-xs font-medium min-h-14',
    'md:flex-none md:flex-row md:gap-2 md:px-3 md:py-2 md:text-sm md:min-h-10',
    isActive ? 'bg-nav-active text-on-nav-active' : 'text-fg hover:bg-nav-hover',
  ].join(' ');

export function Layout() {
  const { user, signOut } = useAuth();
  const nav = useNavigate();
  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only rounded-md bg-primary px-4 py-2 text-on-primary focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50">
        Przejdź do treści
      </a>
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2 sm:px-4">
          <span className="truncate font-semibold">Monitor umów</span>
          <nav
            aria-label="Główna nawigacja"
            className="fixed inset-x-0 bottom-0 z-40 flex gap-1 border-t border-border bg-surface px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:static md:z-auto md:border-0 md:bg-transparent md:p-0"
          >
            {ITEMS.map((i) => (
              <NavLink key={i.to} to={i.to} className={link}>
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 fill-none stroke-current" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  {i.icon}
                </svg>
                {i.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-1 text-sm sm:gap-2">
            <span className="hidden text-muted lg:inline">{user?.email}</span>
            <SessionTimer />
            <ThemeSwitcher />
            <button
              type="button"
              className="min-h-10 rounded-md border border-field px-2 text-fg hover:bg-surface-2 sm:px-3"
              onClick={async () => { await signOut(); nav('/login'); }}
            >
              Wyloguj
            </button>
          </div>
        </div>
      </header>
      {/* Bottom padding keeps content clear of the fixed tab bar on phones. */}
      <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-3 pt-4 pb-24 outline-none sm:px-4 md:py-6">
        <Outlet />
      </main>
    </div>
  );
}
