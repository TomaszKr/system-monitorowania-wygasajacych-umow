/**
 * Sliding session renewal (stateless JWT in the `cm_session` cookie).
 *
 * - `JWT_EXPIRES_IN` (default 15 min) is the idle timeout: every token lives that long from the moment it is issued.
 * - Every cookie-authenticated request (any action in the app) gets a fresh token, so the idle clock
 *   starts again from zero; renewal is throttled to once per `RENEW_MIN_INTERVAL_SEC`.
 * - `SESSION_MAX_AGE` is the hard cap counted from the login (`auth_time` claim): renewal never
 *   extends a session past it, after that the user must sign in again.
 */

/** Default idle timeout (`JWT_EXPIRES_IN`). */
export const DEFAULT_IDLE_TIMEOUT = '15m';

/** At most one renewal (Set-Cookie) per this many seconds: a burst of requests after one click reuses the token. */
export const RENEW_MIN_INTERVAL_SEC = 5;

/** Default hard cap of a session counted from the login. */
export const DEFAULT_SESSION_MAX_AGE = '7d';

export interface SessionClaims {
  iat?: number;
  exp?: number;
  /** Login time (seconds, OIDC name). Missing in tokens issued before renewal existed: `iat` is used then. */
  auth_time?: number;
  /** Version of the second factor passed at login (`users.mfa_enabled_at` in ms); absent without 2FA. */
  mfa?: number;
}

const UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };

/** Parses `SESSION_MAX_AGE`: plain seconds (`3600`) or a number with s/m/h/d (`30m`, `12h`, `7d`). */
export function parseDurationSeconds(value: string | undefined, fallback: string = DEFAULT_SESSION_MAX_AGE): number {
  const raw = (value ?? '').trim() || fallback;
  const m = /^(\d+)\s*([smhd]?)$/i.exec(raw);
  const seconds = m ? Number(m[1]) * UNIT_SECONDS[(m[2] || 's').toLowerCase()] : NaN;
  if (!Number.isSafeInteger(seconds) || seconds <= 0) {
    throw new Error(`Nieprawidłowa wartość SESSION_MAX_AGE: "${raw}" (oczekiwano np. 3600, 30m, 12h, 7d)`);
  }
  return seconds;
}

/** Login time of the session; older tokens without `auth_time` start their session at `iat`. */
export const sessionStart = (c: SessionClaims): number | null => c.auth_time ?? c.iat ?? null;

/** Absolute end of the session (seconds), never extended by renewal. */
export const sessionDeadline = (authTime: number, maxAgeSec: number) => authTime + maxAgeSec;

/**
 * Whether a verified token should be replaced by a fresh one now (every action restarts the idle clock).
 * Renew once the token is at least `RENEW_MIN_INTERVAL_SEC` old (half of its lifetime for very short tokens)
 * and only when the new token would actually outlive the current one (not at the hard cap).
 * `idleSec` is the current JWT_EXPIRES_IN: tokens that live longer than that (issued before it was lowered)
 * are always replaced, which shortens them.
 */
export function shouldRenew(c: SessionClaims, nowSec: number, maxAgeSec: number, idleSec?: number): boolean {
  const start = sessionStart(c);
  if (c.iat === undefined || c.exp === undefined || start === null) return false;
  const lifetime = c.exp - c.iat;
  if (lifetime <= 0 || nowSec >= c.exp) return false;
  if (nowSec - c.iat < Math.min(RENEW_MIN_INTERVAL_SEC, lifetime / 2)) return false;
  // A token issued under a longer idle timeout (e.g. the former 8 h default) is replaced by a shorter one.
  if (idleSec !== undefined && lifetime > idleSec) return true;
  const newExp = Math.min(nowSec + (idleSec ?? lifetime), sessionDeadline(start, maxAgeSec));
  return newExp > c.exp;
}

/** Whole seconds left until the token expires (0 when already expired or unreadable). */
export function secondsLeft(c: Pick<SessionClaims, 'exp'> | null, nowSec: number): number {
  if (!c || c.exp === undefined) return 0;
  return Math.max(0, c.exp - nowSec);
}
