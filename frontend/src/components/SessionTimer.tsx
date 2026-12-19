import { useCallback, useEffect, useRef, useState } from 'react';
import type { AxiosError } from 'axios';
import { api } from '../api';
import { useAuth } from '../auth';
import { WARNING_MS, describeRemaining, formatRemaining, getSessionDeadline, getSessionEndReason, subscribeSessionDeadline } from '../session';

/** Minimum pause between session checks when the server cannot be reached. */
const RECHECK_MS = 5000;

/**
 * Countdown to the automatic sign-out (idle timeout, 15 min by default) with an "Odśwież sesję" button.
 * Any API call renews the session and resets the countdown (see api.ts). When the local countdown
 * reaches zero, the server is asked first (GET /auth/session, which never renews): another tab may have
 * kept the session alive. Only a confirmed end of the session signs the user out.
 */
export function SessionTimer() {
  const { signOut } = useAuth();
  const [deadline, setDeadline] = useState<number | null>(getSessionDeadline);
  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const checking = useRef(false);
  const lastCheck = useRef(0);

  // Take `now` along with a new deadline, otherwise a stale `now` (up to 1 s) would show 15:01.
  useEffect(
    () =>
      subscribeSessionDeadline((d) => {
        setNow(Date.now());
        setDeadline(d);
      }),
    [],
  );

  // Recompute from the absolute deadline every second and when the tab becomes visible again
  // (background tabs throttle timers, so never count down by decrementing).
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const id = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  // A session ended by "Wyloguj" in another tab is not an idle timeout: keep that tab's reason.
  const expire = useCallback(() => signOut(getSessionEndReason() === 'logout' ? 'logout' : 'expired'), [signOut]);

  const remaining = deadline === null ? null : deadline - now;

  useEffect(() => {
    if (remaining !== null && remaining > 0) return;
    if (checking.current || now - lastCheck.current < RECHECK_MS) return;
    checking.current = true;
    lastCheck.current = now;
    api
      .get<{ expiresIn: number }>('/auth/session') // updates the deadline through the response header
      .then((r) => {
        if (!(r.data.expiresIn > 0)) return expire();
      })
      .catch((e: AxiosError) => {
        if (e.response?.status === 401) return expire();
        /* network problem: try again shortly, the server still enforces the expiry */
      })
      .finally(() => {
        checking.current = false;
      });
  }, [remaining, now, expire]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await api.post('/auth/refresh');
    } catch (e) {
      if ((e as AxiosError).response?.status === 401) await expire();
    } finally {
      setRefreshing(false);
    }
  };

  const ms = remaining ?? 0;
  const warning = remaining !== null && ms <= WARNING_MS;
  return (
    <div className="flex shrink-0 items-center gap-1" data-testid="session-timer">
      <span
        role="timer"
        aria-live="off"
        aria-label={`Do automatycznego wylogowania: ${describeRemaining(ms)}`}
        title="Czas do automatycznego wylogowania. Każda akcja w systemie liczy go od nowa."
        className={[
          'inline-flex min-h-10 items-center gap-1 rounded-md px-1 font-mono text-sm tabular-nums sm:px-2',
          warning ? 'bg-warning-bg text-warning-fg ring-1 ring-warning-ring' : 'text-muted',
        ].join(' ')}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="hidden size-4 fill-none stroke-current sm:block" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        {remaining === null ? '--:--' : formatRemaining(ms)}
      </span>
      <button
        type="button"
        onClick={refresh}
        disabled={refreshing}
        aria-label="Odśwież sesję"
        title="Odśwież sesję"
        className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-md border border-field text-fg hover:bg-surface-2 disabled:opacity-60"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className={`size-4 fill-none stroke-current ${refreshing ? 'animate-spin' : ''}`} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6" />
        </svg>
      </button>
      {/* One polite announcement when entering the last minute (the timer itself is not announced every second). */}
      <span className="sr-only" aria-live="polite">
        {warning ? 'Sesja wygaśnie za mniej niż minutę. Użyj przycisku Odśwież sesję, aby ją przedłużyć.' : ''}
      </span>
    </div>
  );
}
