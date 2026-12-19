import { ForbiddenException, Injectable, Logger, OnModuleInit, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User } from '../database/entities';
import { UsersService } from '../users/users.service';

export interface Session {
  accessToken: string;
  maxAgeMs: number;
  user: User;
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly log = new Logger(AuthService.name);

  constructor(private readonly users: UsersService, private readonly jwt: JwtService, private readonly config: ConfigService) {}

  /** Optional admin seed from env (ADMIN_EMAIL + ADMIN_PASSWORD), only when there are no users yet. */
  async onModuleInit() {
    const email = this.config.get<string>('ADMIN_EMAIL');
    const password = this.config.get<string>('ADMIN_PASSWORD');
    if (!email || !password) return;
    if ((await this.users.count()) > 0) return;
    await this.users.create(email, password, 'admin');
    this.log.log(`Utworzono konto administratora ${email} z konfiguracji`);
  }

  /** Signs a session JWT. `maxAgeMs` follows the token's own `exp`, so the cookie never outlives it. */
  private token(user: User): Session {
    const accessToken = this.jwt.sign({ sub: user.id, email: user.email, role: user.role });
    const { exp } = this.jwt.decode<{ exp: number }>(accessToken);
    return { accessToken, maxAgeMs: exp * 1000 - Date.now(), user };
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
