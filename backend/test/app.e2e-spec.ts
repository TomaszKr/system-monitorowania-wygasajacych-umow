import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { addDays, todayIso } from '../src/common/dates';
import { setupApp } from '../src/setup-app';

const MAILPIT = process.env.MAILPIT_API ?? 'http://mailpit:8025';
const today = todayIso('UTC');

describe('Contract monitor API (e2e)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let adminToken: string;
  let userToken: string;

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  /** The JWT now travels only in the HttpOnly `cm_session` cookie; tests reuse it as a Bearer token too. */
  const setCookie = (r: request.Response): string => ([] as string[]).concat(r.headers['set-cookie'] ?? []).find((c) => c.startsWith('cm_session=')) ?? '';
  const sessionToken = (r: request.Response) => setCookie(r).split(';')[0].slice('cm_session='.length);
  const contract = (over: Record<string, unknown> = {}) => ({
    title: 'Umowa serwisowa',
    counterparty: 'ACME Sp. z o.o.',
    endDate: addDays(today, 60),
    responsiblePerson: 'Jan Kowalski',
    ...over,
  });

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    setupApp(app);
    await app.init();
    const ds = app.get(DataSource);
    await ds.query('TRUNCATE users, contracts, notification_settings, notification_logs, audit_logs RESTART IDENTITY CASCADE');
    await fetch(`${MAILPIT}/api/v1/messages`, { method: 'DELETE' });
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app.close();
  });

  describe('auth', () => {
    it('reports open registration on an empty system', async () => {
      const r = await http.get('/api/auth/status').expect(200);
      expect(r.body.registrationOpen).toBe(true);
    });

    it('rejects weak passwords and invalid e-mails (400)', async () => {
      await http.post('/api/auth/register').send({ email: 'x@x.pl', password: 'short' }).expect(400);
      await http.post('/api/auth/register').send({ email: 'nie-email', password: 'dlugiehaslo123' }).expect(400);
    });

    it('registers the first user as admin with a session cookie (201) and never returns the hash or the token', async () => {
      const r = await http.post('/api/auth/register').send({ email: 'Admin@Example.com', password: 'bardzo-tajne-haslo' }).expect(201);
      expect(r.body.user).toMatchObject({ email: 'admin@example.com', role: 'admin' });
      expect(JSON.stringify(r.body)).not.toMatch(/password|token/i);
      adminToken = sessionToken(r);
      expect(adminToken.split('.')).toHaveLength(3);
      // These suites cover the rest of the API; the 2FA requirement has its own file (mfa.e2e-spec.ts).
      await app.get(DataSource).query('UPDATE users SET mfa_required = false');
    });

    it('closes open registration afterwards (403)', async () => {
      await http.post('/api/auth/register').send({ email: 'ktos@example.com', password: 'bardzo-tajne-haslo' }).expect(403);
      const r = await http.get('/api/auth/status').expect(200);
      expect(r.body.registrationOpen).toBe(false);
    });

    it('logs in with correct credentials (200) and refuses wrong ones (401)', async () => {
      const ok = await http.post('/api/auth/login').send({ email: 'admin@example.com', password: 'bardzo-tajne-haslo' }).expect(200);
      expect(ok.body).not.toHaveProperty('accessToken');
      expect(sessionToken(ok)).not.toBe('');
      await http.post('/api/auth/login').send({ email: 'admin@example.com', password: 'zle-haslo-123456' }).expect(401);
      await http.post('/api/auth/login').send({ email: 'brak@example.com', password: 'zle-haslo-123456' }).expect(401);
    });

    it('protects private endpoints (401) and rejects forged tokens', async () => {
      await http.get('/api/contracts').expect(401);
      await http.get('/api/contracts').set(auth('abc.def.ghi')).expect(401);
      await http.get('/api/health').expect(200);
    });

    it('sets the session cookie as HttpOnly, SameSite=Strict, Path=/api with a max age matching the JWT', async () => {
      const r = await http.post('/api/auth/login').send({ email: 'admin@example.com', password: 'bardzo-tajne-haslo' }).expect(200);
      const c = setCookie(r);
      expect(c).toMatch(/; HttpOnly/i);
      expect(c).toMatch(/; SameSite=Strict/i);
      expect(c).toMatch(/; Path=\/api(;|$)/);
      expect(c).not.toMatch(/; Secure/i); // COOKIE_SECURE not set in tests (plain HTTP)
      const maxAge = Number(/Max-Age=(\d+)/i.exec(c)?.[1]);
      expect(maxAge).toBeGreaterThan(15 * 60 - 5); // JWT_EXPIRES_IN defaults to 15 min
      expect(maxAge).toBeLessThanOrEqual(15 * 60);
    });

    it('authenticates with the cookie alone and rejects a forged cookie (401)', async () => {
      const r = await http.get('/api/auth/me').set('Cookie', `cm_session=${adminToken}`).expect(200);
      expect(r.body).toMatchObject({ email: 'admin@example.com', role: 'admin' });
      await http.get('/api/auth/me').set('Cookie', 'cm_session=abc.def.ghi').expect(401);
      await http.get('/api/auth/me').expect(401);
    });

    describe('sliding session renewal (JWT_EXPIRES_IN = 15 min idle timeout, SESSION_MAX_AGE = hard cap)', () => {
      const M = 60;
      const H = 3600;
      const now = () => Math.floor(Date.now() / 1000);
      let admin: { id: string; email: string; role: string };
      /** Back-dated token signed like the app does (same secret); `iat`/`auth_time` in the past. */
      const forge = (o: { iat: number; lifetime: number; authTime?: number }) =>
        app.get(JwtService).sign(
          { sub: admin.id, email: admin.email, role: admin.role, iat: o.iat, ...(o.authTime !== undefined ? { auth_time: o.authTime } : {}) },
          { expiresIn: o.lifetime },
        );
      const claims = (t: string) => app.get(JwtService).decode<{ iat: number; exp: number; auth_time?: number }>(t);
      const maxAge = (c: string) => Number(/Max-Age=(\d+)/i.exec(c)?.[1]);
      const expiresIn = (r: request.Response) => r.headers['x-session-expires-in'];

      beforeAll(async () => {
        admin = (await http.get('/api/auth/me').set(auth(adminToken)).expect(200)).body;
      });

      it('login tokens carry auth_time (login time) and live JWT_EXPIRES_IN (15 min by default)', () => {
        const c = claims(adminToken);
        expect(c.auth_time).toBe(c.iat);
        expect(c.exp - c.iat).toBe(15 * M);
      });

      it('login reports the seconds left in X-Session-Expires-In', async () => {
        const r = await http.post('/api/auth/login').send({ email: 'admin@example.com', password: 'bardzo-tajne-haslo' }).expect(200);
        expect(Number(expiresIn(r))).toBeGreaterThan(15 * M - 5);
        expect(Number(expiresIn(r))).toBeLessThanOrEqual(15 * M);
      });

      it('does not re-issue a token issued a moment ago, but still reports the time left', async () => {
        const fresh = forge({ iat: now(), lifetime: 15 * M, authTime: now() });
        const r = await http.get('/api/contracts').set('Cookie', `cm_session=${fresh}`).expect(200);
        expect(setCookie(r)).toBe('');
        expect(Number(expiresIn(r))).toBeGreaterThan(15 * M - 5);
      });

      it('every action restarts the idle clock: a 3-minute-old token is renewed to the full 15 min', async () => {
        const old = forge({ iat: now() - 3 * M, lifetime: 15 * M, authTime: now() - 3 * M });
        const r = await http.get('/api/contracts').set('Cookie', `cm_session=${old}`).expect(200);
        expect(maxAge(setCookie(r))).toBeGreaterThan(15 * M - 5);
        expect(Number(expiresIn(r))).toBeGreaterThan(15 * M - 5);
        expect(claims(sessionToken(r)).exp).toBeGreaterThan(claims(old).exp);
      });

      it('renews a cookie session issued with the former 8 h lifetime, keeping auth_time', async () => {
        const login = now() - 5 * H;
        const old = forge({ iat: login, lifetime: 8 * H, authTime: login });
        const r = await http.get('/api/auth/me').set('Cookie', `cm_session=${old}`).expect(200);
        const c = setCookie(r);
        expect(c).toMatch(/; HttpOnly/i);
        expect(c).toMatch(/; SameSite=Strict/i);
        expect(c).toMatch(/; Path=\/api(;|$)/);
        expect(maxAge(c)).toBeGreaterThan(15 * M - 5);
        expect(maxAge(c)).toBeLessThanOrEqual(15 * M);
        const fresh = sessionToken(r);
        // Shortened to the current 15 min idle timeout (the old token would have lived 3 more hours).
        expect(claims(fresh).exp - claims(fresh).iat).toBe(15 * M);
        expect(claims(fresh).exp).toBeLessThan(claims(old).exp);
        expect(claims(fresh).auth_time).toBe(login);
        // The renewed token works and is itself fresh: no further Set-Cookie.
        const again = await http.get('/api/auth/me').set('Cookie', `cm_session=${fresh}`).expect(200);
        expect(setCookie(again)).toBe('');
      });

      it('renews on state-changing requests too (with the CSRF header)', async () => {
        const old = forge({ iat: now() - 5 * H, lifetime: 8 * H, authTime: now() - 5 * H });
        const r = await http
          .put('/api/notifications/settings')
          .set('Cookie', `cm_session=${old}`)
          .set('X-Requested-With', 'XMLHttpRequest')
          .send({ enabled: true })
          .expect(200);
        expect(setCookie(r)).toMatch(/^cm_session=/);
      });

      it('never extends a session past SESSION_MAX_AGE (default 7 days)', async () => {
        // Cap 5 min ahead, token ends in 3 min: renewal is cut to the cap instead of +15 min.
        const nearCap = forge({ iat: now() - 12 * M, lifetime: 15 * M, authTime: now() - 7 * 24 * H + 5 * M });
        const r1 = await http.get('/api/auth/me').set('Cookie', `cm_session=${nearCap}`).expect(200);
        expect(maxAge(setCookie(r1))).toBeLessThanOrEqual(5 * M);
        expect(maxAge(setCookie(r1))).toBeGreaterThan(5 * M - 10);
        expect(Number(expiresIn(r1))).toBeLessThanOrEqual(5 * M);
        // Token already ending at the cap: nothing to gain, no Set-Cookie; the countdown shows the time to the cap.
        const atCap = forge({ iat: now() - M, lifetime: 6 * M, authTime: now() - 7 * 24 * H + 5 * M });
        const r2 = await http.get('/api/auth/me').set('Cookie', `cm_session=${atCap}`).expect(200);
        expect(setCookie(r2)).toBe('');
        expect(Number(expiresIn(r2))).toBeLessThanOrEqual(5 * M);
      });

      it('renews tokens issued before auth_time existed, starting the session at their iat', async () => {
        const iat = now() - 5 * H;
        const r = await http.get('/api/auth/me').set('Cookie', `cm_session=${forge({ iat, lifetime: 8 * H })}`).expect(200);
        expect(claims(sessionToken(r)).auth_time).toBe(iat);
      });

      it('does not renew Bearer requests, public routes or logout', async () => {
        const old = forge({ iat: now() - 5 * H, lifetime: 8 * H, authTime: now() - 5 * H });
        const bearer = await http.get('/api/auth/me').set(auth(old)).expect(200);
        expect(setCookie(bearer)).toBe('');
        expect(expiresIn(bearer)).toBeUndefined();
        expect(setCookie(await http.get('/api/auth/me').set(auth(old)).set('Cookie', `cm_session=${old}`).expect(200))).toBe('');
        expect(setCookie(await http.get('/api/auth/status').set('Cookie', `cm_session=${old}`).expect(200))).toBe('');
        const out = await http.post('/api/auth/logout').set('X-Requested-With', 'XMLHttpRequest').set('Cookie', `cm_session=${old}`).expect(204);
        const cookies = ([] as string[]).concat(out.headers['set-cookie'] ?? []).filter((c) => c.startsWith('cm_session='));
        expect(cookies).toHaveLength(1);
        expect(cookies[0]).toMatch(/^cm_session=;/);
      });

      it('GET /auth/session reports the time left WITHOUT renewing (the countdown must not keep a session alive)', async () => {
        const old = forge({ iat: now() - 10 * M, lifetime: 15 * M, authTime: now() - 10 * M });
        const r = await http.get('/api/auth/session').set('Cookie', `cm_session=${old}`).expect(200);
        expect(setCookie(r)).toBe('');
        expect(r.body.expiresIn).toBeGreaterThan(5 * M - 5);
        expect(r.body.expiresIn).toBeLessThanOrEqual(5 * M);
        expect(String(r.body.expiresIn)).toBe(expiresIn(r));
        await http.get('/api/auth/session').expect(401);
      });

      it('POST /auth/refresh ("Odśwież sesję") renews to the full 15 min and needs the CSRF header', async () => {
        const old = forge({ iat: now() - 10 * M, lifetime: 15 * M, authTime: now() - 10 * M });
        await http.post('/api/auth/refresh').set('Cookie', `cm_session=${old}`).expect(403);
        const r = await http.post('/api/auth/refresh').set('Cookie', `cm_session=${old}`).set('X-Requested-With', 'XMLHttpRequest').expect(200);
        expect(maxAge(setCookie(r))).toBeGreaterThan(15 * M - 5);
        expect(r.body.expiresIn).toBeGreaterThan(15 * M - 5);
        await http.post('/api/auth/refresh').set('X-Requested-With', 'XMLHttpRequest').expect(401);
      });

      it('rejects an expired cookie (401) without renewing it', async () => {
        const expired = forge({ iat: now() - 9 * H, lifetime: 8 * H, authTime: now() - 9 * H });
        const r = await http.get('/api/auth/me').set('Cookie', `cm_session=${expired}`).expect(401);
        expect(setCookie(r)).toBe('');
      });
    });

    it('requires X-Requested-With for cookie-authenticated state changes (CSRF, 403)', async () => {
      const cookie = `cm_session=${adminToken}`;
      const body = { enabled: true };
      await http.put('/api/notifications/settings').set('Cookie', cookie).send(body).expect(403);
      await http.put('/api/notifications/settings').set('Cookie', cookie).set('X-Requested-With', 'XMLHttpRequest').send(body).expect(200);
      await http.put('/api/notifications/settings').set(auth(adminToken)).send(body).expect(200);
    });

    it('logout clears the cookie (204) and works without a session', async () => {
      const r = await http.post('/api/auth/logout').set('X-Requested-With', 'XMLHttpRequest').set('Cookie', `cm_session=${adminToken}`).expect(204);
      const c = setCookie(r);
      expect(c).toMatch(/^cm_session=;/);
      expect(c).toMatch(/Expires=Thu, 01 Jan 1970/);
      expect(c).toMatch(/; Path=\/api/);
      await http.post('/api/auth/logout').expect(204);
    });

    it('lets only an admin create users (201 / 403) and sets up a regular user', async () => {
      await http.post('/api/users').set(auth(adminToken)).send({ email: 'user@example.com', password: 'haslo-uzytkownika', role: 'user', mfaRequired: false }).expect(201);
      const login = await http.post('/api/auth/login').send({ email: 'user@example.com', password: 'haslo-uzytkownika' }).expect(200);
      userToken = sessionToken(login);
      await http.post('/api/users').set(auth(userToken)).send({ email: 'x@example.com', password: 'haslo-uzytkownika', role: 'admin' }).expect(403);
      await http.get('/api/users').set(auth(userToken)).expect(403);
    });
  });

  describe('contracts', () => {
    let id: string;

    it('creates a contract (201) with computed status', async () => {
      const r = await http.post('/api/contracts').set(auth(userToken)).send(contract({ responsibleEmail: 'jan@example.com' })).expect(201);
      id = r.body.id;
      expect(r.body).toMatchObject({ title: 'Umowa serwisowa', daysLeft: 60, status: 'active' });
    });

    it('rejects an end date in the past or today (400)', async () => {
      await http.post('/api/contracts').set(auth(userToken)).send(contract({ endDate: addDays(today, -1) })).expect(400);
      await http.post('/api/contracts').set(auth(userToken)).send(contract({ endDate: today })).expect(400);
    });

    it('rejects invalid input (400): bad date, missing fields, unknown fields, start after end', async () => {
      await http.post('/api/contracts').set(auth(userToken)).send(contract({ endDate: '2026-02-30' })).expect(400);
      await http.post('/api/contracts').set(auth(userToken)).send(contract({ endDate: 'jutro' })).expect(400);
      await http.post('/api/contracts').set(auth(userToken)).send({ title: 'x' }).expect(400);
      await http.post('/api/contracts').set(auth(userToken)).send(contract({ ownerId: 'cudzy' })).expect(400);
      await http.post('/api/contracts').set(auth(userToken)).send(contract({ startDate: addDays(today, 100) })).expect(400);
    });

    it('reads, updates and validates the id (200 / 400 / 404)', async () => {
      await http.get(`/api/contracts/${id}`).set(auth(userToken)).expect(200);
      await http.get('/api/contracts/not-a-uuid').set(auth(userToken)).expect(400);
      await http.get('/api/contracts/00000000-0000-4000-8000-000000000000').set(auth(userToken)).expect(404);
      const r = await http.patch(`/api/contracts/${id}`).set(auth(userToken)).send({ title: 'Nowa nazwa', endDate: addDays(today, 20) }).expect(200);
      expect(r.body).toMatchObject({ title: 'Nowa nazwa', daysLeft: 20, status: 'warning' });
      await http.patch(`/api/contracts/${id}`).set(auth(userToken)).send({ endDate: addDays(today, -5) }).expect(400);
    });

    it('lists with filters and reports stats', async () => {
      await http.post('/api/contracts').set(auth(userToken)).send(contract({ title: 'Krytyczna', counterparty: 'Beta', endDate: addDays(today, 3) })).expect(201);
      await http.post('/api/contracts').set(auth(userToken)).send(contract({ title: 'Długa', counterparty: 'Gamma', endDate: addDays(today, 200) })).expect(201);

      const all = await http.get('/api/contracts').set(auth(userToken)).expect(200);
      expect(all.body.map((c: any) => c.title)).toEqual(['Krytyczna', 'Nowa nazwa', 'Długa']); // sorted by end date

      const critical = await http.get('/api/contracts?status=critical').set(auth(userToken)).expect(200);
      expect(critical.body.map((c: any) => c.title)).toEqual(['Krytyczna']);
      const soon = await http.get('/api/contracts?expiringInDays=30').set(auth(userToken)).expect(200);
      expect(soon.body).toHaveLength(2);
      const q = await http.get('/api/contracts?q=gamma').set(auth(userToken)).expect(200);
      expect(q.body.map((c: any) => c.title)).toEqual(['Długa']);
      await http.get('/api/contracts?status=zly').set(auth(userToken)).expect(400);

      const stats = await http.get('/api/contracts/stats').set(auth(userToken)).expect(200);
      expect(stats.body).toEqual({ total: 3, expired: 0, critical: 1, warning: 1, active: 1 });
    });

    it('isolates data between users while the admin sees everything', async () => {
      const adminSees = await http.get('/api/contracts').set(auth(adminToken)).expect(200);
      expect(adminSees.body).toHaveLength(3);
      await http.post('/api/contracts').set(auth(adminToken)).send(contract({ title: 'Admina' })).expect(201);
      const userSees = await http.get('/api/contracts').set(auth(userToken)).expect(200);
      expect(userSees.body).toHaveLength(3);
      const adminContract = (await http.get('/api/contracts?q=Admina').set(auth(adminToken))).body[0];
      await http.get(`/api/contracts/${adminContract.id}`).set(auth(userToken)).expect(404);
      await http.delete(`/api/contracts/${adminContract.id}`).set(auth(userToken)).expect(404);
    });

    it('deletes a contract (204) and writes the audit log', async () => {
      await http.delete(`/api/contracts/${id}`).set(auth(userToken)).expect(204);
      await http.get(`/api/contracts/${id}`).set(auth(userToken)).expect(404);
      const rows = await app.get(DataSource).query(`SELECT action FROM audit_logs WHERE entity='contract' AND action='delete'`);
      expect(rows).toHaveLength(1);
    });
  });

  describe('notifications', () => {
    it('stores and validates settings (200 / 400), with a regular user limited to their own', async () => {
      const r = await http.put('/api/notifications/settings').set(auth(userToken)).send({ recipientEmails: ['Dzial@Example.com'], thresholdDays: [7, 30, 14] }).expect(200);
      expect(r.body).toMatchObject({ recipientEmails: ['dzial@example.com'], thresholdDays: [30, 14, 7], enabled: true });
      await http.put('/api/notifications/settings').set(auth(userToken)).send({ recipientEmails: ['zly'] }).expect(400);
      await http.put('/api/notifications/settings').set(auth(userToken)).send({ thresholdDays: [-1] }).expect(400);
      const mine = await http.get('/api/notifications/settings').set(auth(userToken)).expect(200);
      expect(mine.body.recipientEmails).toEqual(['dzial@example.com']);
    });

    it('forbids manual runs for non-admins (403)', async () => {
      await http.post('/api/notifications/run').set(auth(userToken)).expect(403);
    });

    it('sends one e-mail per reached threshold, once (verified in Mailpit)', async () => {
      const first = await http.post('/api/notifications/run').set(auth(adminToken)).expect(200);
      expect(first.body.sent).toBe(1); // only "Krytyczna" (3 days left) reached the 7-day threshold; "Nowa" etc. were deleted/too far
      const second = await http.post('/api/notifications/run').set(auth(adminToken)).expect(200);
      expect(second.body.sent).toBe(0);

      const list = await (await fetch(`${MAILPIT}/api/v1/messages`)).json();
      expect(list.total).toBe(1);
      const msg = list.messages[0];
      expect(msg.Subject).toContain('Krytyczna');
      expect(msg.To.map((t: any) => t.Address)).toEqual(expect.arrayContaining(['dzial@example.com']));
      const full = await (await fetch(`${MAILPIT}/api/v1/message/${msg.ID}`)).json();
      expect(full.HTML).toContain('Beta');

      const logs = await http.get('/api/notifications/logs').set(auth(adminToken)).expect(200);
      expect(logs.body).toHaveLength(1);
      expect(logs.body[0]).toMatchObject({ status: 'sent', thresholdDays: 7 });
    });

    it('does not alert when notifications are disabled', async () => {
      await http.put('/api/notifications/settings').set(auth(userToken)).send({ enabled: false }).expect(200);
      await http.post('/api/contracts').set(auth(userToken)).send(contract({ title: 'Wylaczona', endDate: addDays(today, 2) })).expect(201);
      const r = await http.post('/api/notifications/run').set(auth(adminToken)).expect(200);
      expect(r.body.sent).toBe(0);
    });
  });
});
