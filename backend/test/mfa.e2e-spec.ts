import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { MailService } from '../src/mail/mail.service';
import { base32Decode, hotp, totpStep } from '../src/mfa/totp';
import { setupApp } from '../src/setup-app';

const MAILPIT = process.env.MAILPIT_API ?? 'http://mailpit:8025';
const PASSWORD = 'bardzo-tajne-haslo';
const XHR = { 'X-Requested-With': 'XMLHttpRequest' };

describe('Two-factor authentication (e2e)', () => {
  let app: INestApplication;
  let ds: DataSource;
  let http: ReturnType<typeof request>;
  let admin: string; // session token of the administrator

  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });
  const cookie = (r: request.Response, name: string) =>
    ([] as string[]).concat(r.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${name}=`)) ?? '';
  const value = (r: request.Response, name: string) => cookie(r, name).split(';')[0].slice(name.length + 1);
  const session = (r: request.Response) => value(r, 'cm_session');
  const totp = (secret: string, offset = 0) => hotp(base32Decode(secret), totpStep(Date.now()) + offset);
  /** A 6-digit code that is certainly wrong now. */
  const wrong = (secret: string) => {
    const valid = [-2, -1, 0, 1, 2].map((o) => totp(secret, o));
    return ['000000', '111111', '222222', '333333', '444444', '555555'].find((c) => !valid.includes(c))!;
  };
  const login = (email: string) => http.post('/api/auth/login').send({ email, password: PASSWORD });
  const verify = (challenge: string, code: string) => http.post('/api/auth/2fa/verify').set('Cookie', `cm_mfa=${challenge}`).set(XHR).send({ code });
  const userId = async (email: string) => (await ds.query('SELECT id FROM users WHERE email = $1', [email]))[0].id as string;
  /** Allows reusing the current code in the next step of a test (30 s per step is too long to wait). */
  const forgetStep = async (email: string) => ds.query('UPDATE user_mfa SET totp_last_step = NULL WHERE user_id = $1', [await userId(email)]);
  const mails = async (to: string) => {
    const list = await (await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
    return list.messages as { ID: string; Subject: string }[];
  };
  const lastCode = async (to: string) => {
    const [m] = await mails(to);
    const full = await (await fetch(`${MAILPIT}/api/v1/message/${m.ID}`)).json();
    return /Kod logowania: (\d{6})/.exec(full.Text)![1];
  };
  const createUser = async (email: string, over: Record<string, unknown> = {}) =>
    (await http.post('/api/users').set(bearer(admin)).send({ email, password: PASSWORD, role: 'user', ...over }).expect(201)).body;
  /** Creates an account and enrols it with an authenticator app. */
  const enrolTotp = async (email: string) => {
    await createUser(email);
    const token = session(await login(email).expect(200));
    const { secret } = (await http.post('/api/auth/2fa/setup').set(bearer(token)).send({ method: 'totp' }).expect(200)).body;
    const r = await http.post('/api/auth/2fa/enable').set(bearer(token)).send({ code: totp(secret) }).expect(200);
    await forgetStep(email);
    return { secret: secret as string, oldToken: token, token: session(r), recoveryCodes: r.body.recoveryCodes as string[] };
  };

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    setupApp(app);
    await app.init();
    ds = app.get(DataSource);
    await ds.query('TRUNCATE users, contracts, notification_settings, notification_logs, audit_logs RESTART IDENTITY CASCADE');
    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    await app.close();
  });

  describe('forced choice of a method', () => {
    let token: string;
    let secret: string;

    it('a new account must set up 2FA first: business endpoints answer 403 with a stable code', async () => {
      const r = await http.post('/api/auth/register').send({ email: 'admin@example.com', password: PASSWORD }).expect(201);
      expect(r.body.user).toMatchObject({ mfaMethod: null, mfaRequired: true, mfaSetupRequired: true });
      token = session(r);
      for (const path of ['/api/contracts', '/api/contracts/stats', '/api/notifications/settings', '/api/users']) {
        const denied = await http.get(path).set(bearer(token)).expect(403);
        expect(denied.body.code).toBe('MFA_SETUP_REQUIRED');
      }
      await http.patch(`/api/users/${r.body.user.id}/2fa`).set(bearer(token)).send({ required: false }).expect(403);
      await http.get('/api/auth/me').set(bearer(token)).expect(200);
      await http.post('/api/auth/2fa/disable').set(bearer(token)).send({ password: PASSWORD }).expect(403);
    });

    it('offers a QR code and a key for Google Authenticator without storing the key in plain text', async () => {
      const r = await http.post('/api/auth/2fa/setup').set(bearer(token)).send({ method: 'totp' }).expect(200);
      secret = r.body.secret;
      expect(r.body.otpauthUrl).toContain(`secret=${secret}`);
      expect(r.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
      const [row] = await ds.query('SELECT * FROM user_mfa');
      expect(JSON.stringify(row)).not.toContain(secret);
      await http.post('/api/auth/2fa/setup').set(bearer(token)).send({ method: 'sms' }).expect(400);
    });

    it('activates only after a correct code, then opens the app and ends password-only sessions', async () => {
      await http.post('/api/auth/2fa/enable').set(bearer(token)).send({ code: wrong(secret) }).expect(400);
      expect((await http.get('/api/auth/me').set(bearer(token))).body.mfaMethod).toBeNull();

      const r = await http.post('/api/auth/2fa/enable').set('Cookie', `cm_session=${token}`).set(XHR).send({ code: totp(secret) }).expect(200);
      expect(r.body.user).toMatchObject({ mfaMethod: 'totp', mfaSetupRequired: false });
      expect(r.body.recoveryCodes).toHaveLength(10);
      expect(([] as string[]).concat(r.headers['set-cookie']).filter((c) => c.startsWith('cm_session='))).toHaveLength(1);
      admin = session(r);
      const claims = (t: string) => app.get(JwtService).decode<{ auth_time: number }>(t);
      expect(claims(admin).auth_time).toBe(claims(token).auth_time);
      await http.get('/api/contracts').set(bearer(admin)).expect(200);
      await http.get('/api/contracts').set(bearer(token)).expect(401);
      await forgetStep('admin@example.com');
    });
  });

  describe('login with an authenticator app', () => {
    const email = 'totp@example.com';
    let e: Awaited<ReturnType<typeof enrolTotp>>;

    beforeAll(async () => {
      e = await enrolTotp(email);
    });

    it('the password alone gives a challenge cookie, not a session', async () => {
      const r = await login(email).expect(200);
      expect(r.body).toEqual({ mfa: { method: 'totp' } });
      expect(cookie(r, 'cm_session')).toBe('');
      const c = cookie(r, 'cm_mfa');
      expect(c).toMatch(/; HttpOnly/i);
      expect(c).toMatch(/; SameSite=Strict/i);
      expect(c).toMatch(/; Path=\/api\/auth\/2fa(;|$)/);
    });

    it('the challenge token is not a session and a session is not a challenge', async () => {
      const challenge = value(await login(email).expect(200), 'cm_mfa');
      await http.get('/api/contracts').set(bearer(challenge)).expect(401);
      await http.get('/api/auth/me').set('Cookie', `cm_session=${challenge}`).expect(401);
      await http.post('/api/auth/2fa/setup').set(bearer(challenge)).send({ method: 'email' }).expect(401);
      await verify(e.token, totp(e.secret)).expect(401);
      await http.post('/api/auth/2fa/verify').send({ code: totp(e.secret) }).expect(401);
      await http.post('/api/auth/2fa/verify').set('Cookie', `cm_mfa=${challenge}`).send({ code: totp(e.secret) }).expect(403); // CSRF header
    });

    it('a correct code signs in once; the same code is refused the second time', async () => {
      const challenge = value(await login(email).expect(200), 'cm_mfa');
      const code = totp(e.secret);
      const r = await verify(challenge, ` ${code.slice(0, 3)} ${code.slice(3)} `).expect(200);
      expect(r.body.user).toMatchObject({ email, mfaMethod: 'totp' });
      expect(cookie(r, 'cm_mfa')).toMatch(/^cm_mfa=;/);
      await http.get('/api/contracts').set(bearer(session(r))).expect(200);
      const again = await verify(challenge, code).expect(400);
      expect(again.body.message).toContain('już użyty');
      await forgetStep(email);
    });

    it('renewed sessions keep the second factor', async () => {
      const now = Math.floor(Date.now() / 1000);
      const { mfa, sub } = app.get(JwtService).decode<{ mfa: number; sub: string }>(e.token);
      const old = app.get(JwtService).sign({ sub, mfa, iat: now - 300, auth_time: now - 300 }, { expiresIn: 900 });
      const r = await http.get('/api/contracts').set('Cookie', `cm_session=${old}`).expect(200);
      await http.get('/api/contracts').set('Cookie', `cm_session=${session(r)}`).expect(200);
    });

    it('a recovery code works once, also typed in lower case', async () => {
      const code = e.recoveryCodes[0].toLowerCase();
      const first = await verify(value(await login(email), 'cm_mfa'), code).expect(200);
      expect((await http.get('/api/auth/2fa').set(bearer(session(first))).expect(200)).body).toEqual({ method: 'totp', required: true, recoveryCodesLeft: 9 });
      await verify(value(await login(email), 'cm_mfa'), code).expect(400);
    });

    it('locks after 5 wrong codes, even in parallel and for a correct code, until the lock expires', async () => {
      const challenge = value(await login(email), 'cm_mfa');
      await verify(challenge, totp(e.secret)).expect(200); // resets the counter
      await forgetStep(email);
      const statuses = (await Promise.all(Array.from({ length: 8 }, () => verify(challenge, wrong(e.secret))))).map((r) => r.status).sort();
      expect(statuses).toEqual([400, 400, 400, 400, 429, 429, 429, 429]);
      await verify(challenge, totp(e.secret)).expect(429);
      await verify(challenge, e.recoveryCodes[1]).expect(429);
      await ds.query(`UPDATE user_mfa SET locked_until = now() - interval '1 second'`);
      await verify(challenge, totp(e.secret)).expect(200);
      await forgetStep(email);
    });
  });

  describe('e-mail codes', () => {
    const email = 'mail@example.com';
    const expireCooldown = async () => ds.query(`UPDATE user_mfa SET email_code_sent_at = now() - interval '2 minutes' WHERE user_id = $1`, [await userId(email)]);

    it('are confirmed during setup and then required at login, each one once', async () => {
      await createUser(email);
      const token = session(await login(email).expect(200));
      const start = await http.post('/api/auth/2fa/setup').set(bearer(token)).send({ method: 'email' }).expect(200);
      expect(start.body).toEqual({ method: 'email', codeSent: true });
      expect((await mails(email))[0].Subject).not.toMatch(/\d{6}/);
      const setupCode = await lastCode(email);
      await http.post('/api/auth/2fa/enable').set(bearer(token)).send({ code: setupCode }).expect(200);

      const r = await login(email).expect(200);
      expect(r.body).toEqual({ mfa: { method: 'email', codeSent: true } });
      const code = await lastCode(email);
      await verify(value(r, 'cm_mfa'), code).expect(200);
      await verify(value(r, 'cm_mfa'), code).expect(400);
    });

    it('are sent at most once a minute; the earlier code stays valid until a new one replaces it', async () => {
      const r = await login(email).expect(200);
      const count = (await mails(email)).length;
      const first = await lastCode(email);
      await login(email).expect(200);
      await http.post('/api/auth/2fa/resend').set('Cookie', `cm_mfa=${value(r, 'cm_mfa')}`).set(XHR).expect(200);
      expect(await mails(email)).toHaveLength(count);

      await expireCooldown();
      await http.post('/api/auth/2fa/resend').set('Cookie', `cm_mfa=${value(r, 'cm_mfa')}`).set(XHR).expect(200);
      expect(await mails(email)).toHaveLength(count + 1);
      const second = await lastCode(email);
      if (second !== first) await verify(value(r, 'cm_mfa'), first).expect(400);
      await verify(value(r, 'cm_mfa'), second).expect(200);
      await http.post('/api/auth/2fa/resend').expect(401);
    });

    it('expire after 10 minutes', async () => {
      const r = await login(email).expect(200);
      const code = await lastCode(email);
      await ds.query(`UPDATE user_mfa SET email_code_sent_at = now() - interval '11 minutes'`);
      await verify(value(r, 'cm_mfa'), code).expect(400);
    });

    it('report a mail server failure instead of pretending the code went out', async () => {
      const spy = jest.spyOn(app.get(MailService), 'send').mockRejectedValue(new Error('SMTP down'));
      const r = await login(email).expect(200);
      expect(r.body).toEqual({ mfa: { method: 'email', codeSent: false } });
      spy.mockRestore();
      // No cooldown after a failure: the next attempt sends at once.
      const retry = await http.post('/api/auth/2fa/resend').set('Cookie', `cm_mfa=${value(r, 'cm_mfa')}`).set(XHR).expect(200);
      expect(retry.body.codeSent).toBe(true);
      await verify(value(r, 'cm_mfa'), await lastCode(email)).expect(200);
    });
  });

  describe('requirement set by the administrator', () => {
    it('off: the user goes straight in; on: applies at once to the open session', async () => {
      const u = await createUser('opcja@example.com', { mfaRequired: false });
      expect(u.mfaRequired).toBe(false);
      const token = session(await login('opcja@example.com').expect(200));
      await http.get('/api/contracts').set(bearer(token)).expect(200);

      const on = await http.patch(`/api/users/${u.id}/2fa`).set(bearer(admin)).send({ required: true }).expect(200);
      expect(on.body).toMatchObject({ id: u.id, mfaRequired: true, mfaMethod: null });
      expect((await http.get('/api/contracts').set(bearer(token)).expect(403)).body.code).toBe('MFA_SETUP_REQUIRED');

      await http.patch(`/api/users/${u.id}/2fa`).set(bearer(admin)).send({ required: false }).expect(200);
      await http.get('/api/contracts').set(bearer(token)).expect(200);
      const log = await ds.query(`SELECT details FROM audit_logs WHERE action = '2fa_requirement' AND entity_id = $1 ORDER BY created_at`, [u.id]);
      expect(log.map((l: any) => l.details.required)).toEqual([true, false]);
    });

    it('voluntary setup, change and removal need the password; removal is refused while 2FA is required', async () => {
      const email = 'opcja@example.com';
      const id = await userId(email);
      const token = session(await login(email).expect(200));
      await http.post('/api/auth/2fa/setup').set(bearer(token)).send({ method: 'totp' }).expect(400);
      await http.post('/api/auth/2fa/setup').set(bearer(token)).send({ method: 'totp', password: 'zle-haslo-123' }).expect(400);
      const { secret } = (await http.post('/api/auth/2fa/setup').set(bearer(token)).send({ method: 'totp', password: PASSWORD }).expect(200)).body;
      const t2 = session(await http.post('/api/auth/2fa/enable').set(bearer(token)).send({ code: totp(secret) }).expect(200));

      // Turning the requirement off does not switch an active second factor off.
      expect((await login(email).expect(200)).body.mfa.method).toBe('totp');

      await http.patch(`/api/users/${id}/2fa`).set(bearer(admin)).send({ required: true }).expect(200);
      await http.post('/api/auth/2fa/disable').set(bearer(t2)).send({ password: PASSWORD }).expect(403);

      // Changing the method: the old one stays active until the new one is confirmed.
      await http.post('/api/auth/2fa/setup').set(bearer(t2)).send({ method: 'email', password: PASSWORD }).expect(200);
      expect((await http.get('/api/auth/2fa').set(bearer(t2))).body.method).toBe('totp');
      const t3 = session(await http.post('/api/auth/2fa/enable').set(bearer(t2)).send({ code: await lastCode(email) }).expect(200));
      await http.get('/api/contracts').set(bearer(t2)).expect(401);

      const codes = await http.post('/api/auth/2fa/recovery-codes').set(bearer(t3)).send({ password: PASSWORD }).expect(200);
      expect(codes.body.recoveryCodes).toHaveLength(10);

      await http.patch(`/api/users/${id}/2fa`).set(bearer(admin)).send({ required: false }).expect(200);
      await http.post('/api/auth/2fa/disable').set(bearer(t3)).send({ password: 'zle-haslo-123' }).expect(400);
      const off = await http.post('/api/auth/2fa/disable').set('Cookie', `cm_session=${t3}`).set(XHR).send({ password: PASSWORD }).expect(200);
      expect(off.body.user).toMatchObject({ mfaMethod: null, mfaSetupRequired: false });
      await http.get('/api/contracts').set('Cookie', `cm_session=${session(off)}`).expect(200); // this browser stays signed in
      await http.get('/api/contracts').set(bearer(t3)).expect(401);
      expect(session(await login(email).expect(200))).not.toBe('');
    });

    it('reset after a lost phone removes the factor, ends open sessions and a login in progress', async () => {
      const email = 'zgubiony@example.com';
      const e = await enrolTotp(email);
      const challenge = value(await login(email), 'cm_mfa');
      await http.delete(`/api/users/${await userId(email)}/2fa`).set(bearer(admin)).expect(204);
      await verify(challenge, totp(e.secret)).expect(401);
      // The browser on the lost phone must not be able to enrol its own factor.
      await http.get('/api/auth/me').set(bearer(e.token)).expect(401);
      await http.post('/api/auth/2fa/setup').set(bearer(e.token)).send({ method: 'totp' }).expect(401);
      const r = await login(email).expect(200);
      expect(r.body.user).toMatchObject({ mfaMethod: null, mfaSetupRequired: true });
    });

    it('is reserved for administrators, validates input and leaks no secrets', async () => {
      const u = await createUser('zwykly@example.com', { mfaRequired: false });
      const token = session(await login('zwykly@example.com').expect(200));
      await http.patch(`/api/users/${u.id}/2fa`).set(bearer(token)).send({ required: true }).expect(403);
      await http.delete(`/api/users/${u.id}/2fa`).set(bearer(token)).expect(403);
      await http.patch(`/api/users/${u.id}/2fa`).set(bearer(admin)).send({ required: 'tak' }).expect(400);
      await http.patch('/api/users/00000000-0000-4000-8000-000000000000/2fa').set(bearer(admin)).send({ required: true }).expect(404);
      await http.delete(`/api/users/${await userId('admin@example.com')}/2fa`).set(bearer(admin)).expect(400);
      const list = await http.get('/api/users').set(bearer(admin)).expect(200);
      expect(Object.keys(list.body[0]).sort()).toEqual(['createdAt', 'email', 'id', 'mfaEnabledAt', 'mfaMethod', 'mfaRequired', 'role']);
    });
  });
});
