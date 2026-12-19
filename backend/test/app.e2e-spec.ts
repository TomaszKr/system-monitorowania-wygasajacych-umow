import { INestApplication } from '@nestjs/common';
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
      expect(maxAge).toBeGreaterThan(8 * 3600 - 60);
      expect(maxAge).toBeLessThanOrEqual(8 * 3600);
    });

    it('authenticates with the cookie alone and rejects a forged cookie (401)', async () => {
      const r = await http.get('/api/auth/me').set('Cookie', `cm_session=${adminToken}`).expect(200);
      expect(r.body).toMatchObject({ email: 'admin@example.com', role: 'admin' });
      await http.get('/api/auth/me').set('Cookie', 'cm_session=abc.def.ghi').expect(401);
      await http.get('/api/auth/me').expect(401);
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
      await http.post('/api/users').set(auth(adminToken)).send({ email: 'user@example.com', password: 'haslo-uzytkownika', role: 'user' }).expect(201);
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
