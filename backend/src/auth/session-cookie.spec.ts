import type { Request, Response } from 'express';
import { csrfGuardMiddleware, isCookieSecure, readCookie, sessionCookieOptions } from './session-cookie';

describe('readCookie', () => {
  it('finds the named cookie among others and decodes it', () => {
    expect(readCookie('a=1; cm_session=abc.def%2Eghi; theme=dark', 'cm_session')).toBe('abc.def.ghi');
  });
  it('returns null when missing, empty, malformed or a prefix match only', () => {
    expect(readCookie(undefined, 'cm_session')).toBeNull();
    expect(readCookie('cm_session=', 'cm_session')).toBeNull();
    expect(readCookie('cm_session_old=x; foo', 'cm_session')).toBeNull();
    expect(readCookie('cm_session=%E0%A4%A', 'cm_session')).toBeNull();
  });
});

describe('sessionCookieOptions', () => {
  it('is HttpOnly, SameSite=Strict and scoped to /api', () => {
    expect(sessionCookieOptions(false, 1000)).toEqual({ httpOnly: true, sameSite: 'strict', secure: false, path: '/api', maxAge: 1000 });
  });
  it('never uses a negative max age and omits it when not given', () => {
    expect(sessionCookieOptions(true, -5).maxAge).toBe(0);
    expect(sessionCookieOptions(true)).not.toHaveProperty('maxAge');
  });
  it('parses COOKIE_SECURE strictly', () => {
    expect(isCookieSecure('true')).toBe(true);
    expect(isCookieSecure(' TRUE ')).toBe(true);
    expect(isCookieSecure('1')).toBe(false);
    expect(isCookieSecure(undefined)).toBe(false);
  });
});

describe('csrfGuardMiddleware', () => {
  const run = (method: string, headers: Record<string, string>) => {
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() } as unknown as Response & { status: jest.Mock };
    const next = jest.fn();
    csrfGuardMiddleware({ method, headers } as unknown as Request, res, next);
    return { next, res };
  };
  const cookie = { cookie: 'cm_session=t' };

  it('blocks a cookie-authenticated state change without X-Requested-With (403)', () => {
    const { next, res } = run('POST', cookie);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });
  it('lets through: safe methods, the SPA header, Bearer clients and cookie-less requests', () => {
    expect(run('GET', cookie).next).toHaveBeenCalled();
    expect(run('DELETE', { ...cookie, 'x-requested-with': 'XMLHttpRequest' }).next).toHaveBeenCalled();
    expect(run('PATCH', { ...cookie, authorization: 'Bearer x' }).next).toHaveBeenCalled();
    expect(run('POST', {}).next).toHaveBeenCalled();
  });
});
