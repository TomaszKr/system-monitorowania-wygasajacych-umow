import { ForbiddenException } from '@nestjs/common';
import type { CookieOptions, NextFunction, Request, Response } from 'express';

/** Name of the HttpOnly cookie that carries the JWT. Scoped to /api, so the SPA's JS never sees it. */
export const SESSION_COOKIE = 'cm_session';
export const SESSION_COOKIE_PATH = '/api';

/** Header the SPA sends on every request. A cross-site form or <img> cannot set custom headers. */
export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'XMLHttpRequest';

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Minimal Cookie header parser (avoids an extra dependency for one cookie). */
export function readCookie(header: string | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const raw = part.slice(eq + 1).trim();
    if (!raw) return null;
    try {
      return decodeURIComponent(raw);
    } catch {
      return null;
    }
  }
  return null;
}

/** passport-jwt extractor: the session cookie. */
export const fromSessionCookie = (req: Request): string | null => readCookie(req.headers?.cookie, SESSION_COOKIE);

/** `Secure` only when the app is served over HTTPS (COOKIE_SECURE=true); plain-HTTP setups would drop the cookie. */
export function sessionCookieOptions(secure: boolean, maxAgeMs?: number): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'strict',
    secure,
    path: SESSION_COOKIE_PATH,
    ...(maxAgeMs !== undefined ? { maxAge: Math.max(0, maxAgeMs) } : {}),
  };
}

export const isCookieSecure = (value: string | undefined) => (value ?? '').trim().toLowerCase() === 'true';

/** Writes the session JWT into the cookie; its max age follows the token's `exp`. */
export function setSessionCookie(res: Response, token: string, maxAgeMs: number, secure: boolean) {
  res.cookie(SESSION_COOKIE, token, sessionCookieOptions(secure, maxAgeMs));
}

/**
 * Seconds left in the session, sent on every cookie-authenticated response (and on login).
 * Relative, not an absolute time, so the SPA countdown does not depend on the client's clock being right.
 */
export const SESSION_EXPIRES_HEADER = 'X-Session-Expires-In';

export function setSessionExpiresHeader(res: Response, seconds: number) {
  res.setHeader(SESSION_EXPIRES_HEADER, String(Math.max(0, Math.floor(seconds))));
}

/** True when the request carries an explicit Bearer token (API client); such requests never get a cookie. */
export const hasBearer = (req: Request) => /^Bearer\s/i.test(req.headers.authorization ?? '');

/**
 * CSRF defence in depth (on top of SameSite=Strict): a state-changing request that would be
 * authenticated by the session cookie must carry `X-Requested-With: XMLHttpRequest`.
 * Requests with an explicit Bearer token (API clients) or without the cookie are not affected.
 */
export function csrfGuardMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!UNSAFE_METHODS.has(req.method)) return next();
  if (!fromSessionCookie(req)) return next();
  if (hasBearer(req)) return next();
  if (req.headers[CSRF_HEADER] !== CSRF_HEADER_VALUE) {
    // Raw Express middleware runs outside Nest's exception filters, so answer in Nest's error format here.
    const err = new ForbiddenException('Brak nagłówka X-Requested-With (ochrona CSRF)');
    res.status(err.getStatus()).json(err.getResponse());
    return;
  }
  next();
}
