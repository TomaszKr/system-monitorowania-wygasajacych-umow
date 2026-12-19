/**
 * Sliding session renewal (stateless JWT in the `cm_session` cookie).
 *
 * - `JWT_EXPIRES_IN` is the idle timeout: every token lives that long from the moment it is issued.
 * - A cookie-authenticated request made after half of the token's lifetime gets a fresh token,
 *   so an active user is never logged out in the middle of work.
 * - `SESSION_MAX_AGE` is the hard cap counted from the login (`auth_time` claim): renewal never
 *   extends a session past it, after that the user must sign in again.
 */

/** Default hard cap of a session counted from the login. */
export const DEFAULT_SESSION_MAX_AGE = '7d';

export interface SessionClaims {
  iat?: number;
  exp?: number;
  /** Login time (seconds, OIDC name). Missing in tokens issued before renewal existed: `iat` is used then. */
  auth_time?: number;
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
 * Whether a verified token should be replaced by a fresh one now.
 * Renew only past half of the token's own lifetime (at most one Set-Cookie per half-life)
 * and only when the new token would actually outlive the current one (not at the hard cap).
 */
export function shouldRenew(c: SessionClaims, nowSec: number, maxAgeSec: number): boolean {
  const start = sessionStart(c);
  if (c.iat === undefined || c.exp === undefined || start === null) return false;
  const lifetime = c.exp - c.iat;
  if (lifetime <= 0 || nowSec >= c.exp) return false;
  if (nowSec - c.iat < lifetime / 2) return false;
  const newExp = Math.min(nowSec + lifetime, sessionDeadline(start, maxAgeSec));
  return newExp > c.exp;
}
