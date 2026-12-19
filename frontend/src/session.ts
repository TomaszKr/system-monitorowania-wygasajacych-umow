/* Session countdown (task ac8e3339). The JWT sits in an HttpOnly cookie, so the SPA cannot read its expiry;
   the backend reports the seconds left in `X-Session-Expires-In` on every authenticated response instead.
   Every API call the user triggers renews the session on the server and resets the countdown here.
   The deadline is kept as an absolute time on this machine's clock (not a decrementing counter, which
   background tabs throttle) and shared between tabs through localStorage: activity in one tab keeps
   the countdown of the others correct. */

export const SESSION_EXPIRES_HEADER = 'x-session-expires-in';
/** Below this the countdown turns into a warning and screen readers get one announcement. */
export const WARNING_MS = 60_000;
const STORAGE_KEY = 'cm_session_deadline';
/** Why the session ended in some tab ('logout' | 'expired'): other tabs show the right message on their 401. */
const END_KEY = 'cm_session_end';

/** Absolute deadline (ms) from the header value, or null when absent/invalid. */
export function deadlineFromHeader(value: unknown, now: number): number | null {
  if (value === undefined || value === null || value === '') return null;
  const sec = Number(value);
  if (!Number.isFinite(sec) || sec < 0) return null;
  return now + sec * 1000;
}

/** "mm:ss" (or "h:mm:ss" for long sessions); rounds up so 0:00 means really expired. */
export function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** Spoken form for assistive tech, e.g. "14 min 5 s". */
export function describeRemaining(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m} min ${s} s` : `${s} s`;
}

type Listener = (deadline: number | null) => void;
const listeners = new Set<Listener>();
let current: number | null = null;

function readStored(): number | null {
  try {
    const v = Number(localStorage.getItem(STORAGE_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function emit() {
  for (const l of listeners) l(current);
}

/** Records a new deadline (from a response header) and shares it with other tabs. */
export function setSessionDeadline(deadline: number | null) {
  current = deadline;
  try {
    if (deadline === null) localStorage.removeItem(STORAGE_KEY);
    else {
      localStorage.setItem(STORAGE_KEY, String(deadline));
      localStorage.removeItem(END_KEY); // a live session: forget how an earlier one ended
    }
  } catch {
    /* storage unavailable: this tab still counts down on its own */
  }
  emit();
}

export const getSessionDeadline = () => current ?? readStored();

/** Records why the session ended (before the deadline is cleared, so other tabs read it on their check). */
export function setSessionEndReason(reason: 'logout' | 'expired' | null) {
  try {
    if (reason === null) localStorage.removeItem(END_KEY);
    else localStorage.setItem(END_KEY, reason);
  } catch {
    /* storage unavailable */
  }
}

export function getSessionEndReason(): 'logout' | 'expired' | null {
  try {
    const v = localStorage.getItem(END_KEY);
    return v === 'logout' || v === 'expired' ? v : null;
  } catch {
    return null;
  }
}

/** Subscribes to deadline changes from this tab and from other tabs (storage event). */
export function subscribeSessionDeadline(l: Listener): () => void {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== STORAGE_KEY) return;
    current = e.newValue ? Number(e.newValue) || null : null;
    l(current);
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', onStorage);
  };
}
