import { ForbiddenException, Injectable, Logger, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { AuthUser } from '../common/decorators';
import { UsersService } from '../users/users.service';
import { SessionClaims, parseDurationSeconds, secondsLeft, sessionDeadline, sessionStart, shouldRenew } from './session-renewal';

export interface Session {
  accessToken: string;
  maxAgeMs: number;
  user: AuthUser;
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly log = new Logger(AuthService.name);

  /** Hard cap of a session from the login (SESSION_MAX_AGE), validated at startup. */
  private readonly maxSessionSec: number;

  /** Idle timeout (JWT_EXPIRES_IN) in seconds. */
  private readonly idleSec: number;

  constructor(private readonly users: UsersService, private readonly jwt: JwtService, private readonly config: ConfigService) {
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
  private token(user: AuthUser, authTime = Math.floor(Date.now() / 1000)): Session {
    const payload = { sub: user.id, email: user.email, role: user.role, auth_time: authTime };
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
    return this.token(user, sessionStart(claims)!);
  }

  /** Seconds left in a verified token (the SPA countdown; the cookie itself is HttpOnly). */
  expiresInSec(verifiedToken: string, now = Date.now()): number {
    return secondsLeft(this.jwt.decode<SessionClaims | null>(verifiedToken), Math.floor(now / 1000));
  }

  /** Open registration is allowed only for the very first account, which becomes the admin. */
  async register(email: string, password: string) {
    if ((await this.users.count()) > 0) throw new ForbiddenException('Rejestracja jest zamknięta. Konto utworzy administrator.');
    return this.token(await this.users.create(email, password, 'admin'));
  }

  async login(email: string, password: string) {
    const user = await this.users.findByEmailWithHash(email);
    if (!user || !(await this.users.verifyPassword(password, user.passwordHash))) {
      throw new UnauthorizedException('Nieprawidłowy e-mail lub hasło');
    }
    return this.token((await this.users.findById(user.id))!);
  }

  /** Lets the UI know whether to show the first-run registration form. */
  async status() {
    return { registrationOpen: (await this.users.count()) === 0 };
  }
}
