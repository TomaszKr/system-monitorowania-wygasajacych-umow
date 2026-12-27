import { ForbiddenException, Injectable, Logger, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { AuthUser, toAuthUser } from '../common/decorators';
import type { MfaMethod, User } from '../database/entities/user.entity';
import { MfaService } from '../mfa/mfa.service';
import { UsersService } from '../users/users.service';
import { fromSessionCookie, hasBearer } from './session-cookie';
import { SessionClaims, parseDurationSeconds, secondsLeft, sessionDeadline, sessionStart, shouldRenew } from './session-renewal';

export interface Session {
  accessToken: string;
  maxAgeMs: number;
  user: AuthUser;
}

/** The password was correct, but the account needs a second factor: no session yet. */
export interface Challenge {
  challengeToken: string;
  maxAgeMs: number;
  method: MfaMethod;
  /** Only for the e-mail method: whether the code went out. */
  codeSent?: boolean;
}

/** Marks the challenge token; JwtStrategy refuses any token that has a purpose. */
const CHALLENGE_PURPOSE = '2fa';
const CHALLENGE_TTL_SEC = 10 * 60;

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly log = new Logger(AuthService.name);

  /** Hard cap of a session from the login (SESSION_MAX_AGE), validated at startup. */
  private readonly maxSessionSec: number;

  /** Idle timeout (JWT_EXPIRES_IN) in seconds. */
  private readonly idleSec: number;

  constructor(private readonly users: UsersService, private readonly mfa: MfaService, private readonly jwt: JwtService, private readonly config: ConfigService) {
    this.maxSessionSec = parseDurationSeconds(config.get<string>('SESSION_MAX_AGE'));
    // Idle timeout exactly as jsonwebtoken interprets JWT_EXPIRES_IN (any `ms` format): sign a probe token once.
    const probe = this.jwt.decode<{ iat: number; exp: number }>(this.jwt.sign({ probe: true }));
    this.idleSec = probe.exp - probe.iat;
  }

  /** Optional admin seed from env (ADMIN_EMAIL + ADMIN_PASSWORD), only when there are no users yet. */
  async onModuleInit() {
    const email = this.config.get<string>('ADMIN_EMAIL');
    const password = this.config.get<string>('ADMIN_PASSWORD');
    if (!email || !password) return;
    if ((await this.users.count()) > 0) return;
    await this.users.create(email, password, 'admin');
    this.log.log(`Utworzono konto administratora ${email} z konfiguracji`);
  }

  /**
   * Signs a session JWT valid for JWT_EXPIRES_IN, but never past the session's hard cap
   * (`authTime` + SESSION_MAX_AGE). `maxAgeMs` follows the token's own `exp`, so the cookie never outlives it.
   * The payload is always built fresh: jsonwebtoken rejects a payload that already has `exp`.
   */
  private token(user: AuthUser, mfa: number | undefined, authTime = Math.floor(Date.now() / 1000)): Session {
    const payload = { sub: user.id, email: user.email, role: user.role, auth_time: authTime, ...(mfa !== undefined ? { mfa } : {}) };
    let accessToken = this.jwt.sign(payload);
    let { exp } = this.jwt.decode<{ exp: number }>(accessToken);
    const deadline = sessionDeadline(authTime, this.maxSessionSec);
    if (exp > deadline) {
      accessToken = this.jwt.sign(payload, { expiresIn: Math.max(1, deadline - Math.floor(Date.now() / 1000)) });
      exp = this.jwt.decode<{ exp: number }>(accessToken).exp;
    }
    return { accessToken, maxAgeMs: exp * 1000 - Date.now(), user };
  }

  /**
   * Sliding renewal: a fresh token for an already verified one (every action restarts the idle clock).
   * `user` comes from the DB (JwtStrategy.validate), so a changed role or e-mail lands in the new token.
   * Returns null when no renewal is due (fresh token, hard cap reached, unreadable claims).
   */
  renew(verifiedToken: string, user: AuthUser, now = Date.now()): Session | null {
    const claims = this.jwt.decode<SessionClaims | null>(verifiedToken);
    if (!claims || !shouldRenew(claims, Math.floor(now / 1000), this.maxSessionSec, this.idleSec)) return null;
    return this.token(user, claims.mfa, sessionStart(claims)!);
  }

  /** Session for a user who has just proved the current second factor (if there is one). */
  private sessionFor(user: User, authTime?: number): Session {
    return this.token(toAuthUser(user), user.mfaEnabledAt?.getTime(), authTime);
  }

  /** New token for the current, already verified session after 2FA was enabled in it; the login time is kept. */
  reissue(req: Request, user: User): Session {
    const token = hasBearer(req) ? req.headers.authorization!.replace(/^Bearer\s+/i, '') : fromSessionCookie(req);
    const claims = token ? this.jwt.decode<SessionClaims | null>(token) : null;
    return this.sessionFor(user, (claims && sessionStart(claims)) ?? undefined);
  }

  /** Seconds left in a verified token (the SPA countdown; the cookie itself is HttpOnly). */
  expiresInSec(verifiedToken: string, now = Date.now()): number {
    return secondsLeft(this.jwt.decode<SessionClaims | null>(verifiedToken), Math.floor(now / 1000));
  }

  /** Open registration is allowed only for the very first account, which becomes the admin. */
  async register(email: string, password: string) {
    if ((await this.users.count()) > 0) throw new ForbiddenException('Rejestracja jest zamknięta. Konto utworzy administrator.');
    return this.sessionFor(await this.users.create(email, password, 'admin'));
  }

  /** Step one: the password. Accounts with 2FA get a challenge instead of a session. */
  async login(email: string, password: string): Promise<Session | Challenge> {
    const user = await this.users.findByEmailWithHash(email);
    if (!user || !(await this.users.verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedException('Nieprawidłowy e-mail lub hasło');
    }
    if (!user.mfaMethod) return this.sessionFor(user);
    return {
      challengeToken: this.jwt.sign({ sub: user.id, purpose: CHALLENGE_PURPOSE }, { expiresIn: CHALLENGE_TTL_SEC }),
      maxAgeMs: CHALLENGE_TTL_SEC * 1000,
      method: user.mfaMethod,
      ...(user.mfaMethod === 'email' ? { codeSent: await this.mfa.sendEmailCode(user) } : {}),
    };
  }

  /** The user a challenge token was issued for; 401 sends the login screen back to the password step. */
  private async challengedUser(challengeToken: string | null): Promise<User> {
    const expired = () => new UnauthorizedException('Czas na podanie kodu minął. Zaloguj się ponownie.');
    if (!challengeToken) throw expired();
    let claims: { sub: string; purpose?: string };
    try {
      claims = this.jwt.verify(challengeToken);
    } catch {
      throw expired();
    }
    if (claims.purpose !== CHALLENGE_PURPOSE) throw expired();
    const user = await this.users.findById(claims.sub);
    if (!user?.mfaMethod) throw expired(); // e.g. 2FA was reset by an administrator in the meantime
    return user;
  }

  /** Step two: the code. */
  async completeLogin(challengeToken: string | null, code: string): Promise<Session> {
    const { id } = await this.challengedUser(challengeToken);
    return this.sessionFor(await this.mfa.verifyLogin(id, code));
  }

  async resendCode(challengeToken: string | null): Promise<boolean> {
    const user = await this.challengedUser(challengeToken);
    return user.mfaMethod === 'email' ? this.mfa.sendEmailCode(user) : false;
  }

  /** Lets the UI know whether to show the first-run registration form. */
  async status() {
    return { registrationOpen: (await this.users.count()) === 0 };
  }
}
