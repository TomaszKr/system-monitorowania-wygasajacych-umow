import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { toAuthUser } from '../common/decorators';
import { UsersService } from '../users/users.service';
import { fromSessionCookie } from './session-cookie';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(config: ConfigService, private readonly users: UsersService) {
    super({
      // Browser: HttpOnly session cookie. API clients/scripts: Authorization: Bearer (kept for compatibility).
      jwtFromRequest: ExtractJwt.fromExtractors([fromSessionCookie, ExtractJwt.fromAuthHeaderAsBearerToken()]),
      ignoreExpiration: false,
      secretOrKey: config.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: { sub: string; purpose?: string; mfa?: number }) {
    // The 2FA challenge token is signed with the same key but proves only the password: never a session.
    if (payload.purpose) throw new UnauthorizedException();
    const user = await this.users.findById(payload.sub);
    if (!user) throw new UnauthorizedException();
    // A session belongs to the second factor it was opened with (or to none). Enabling, changing, disabling or
    // resetting 2FA ends the others: e.g. a browser left signed in on a lost phone must not enrol a new factor.
    if ((payload.mfa ?? null) !== (user.mfaEnabledAt?.getTime() ?? null)) throw new UnauthorizedException();
    return toAuthUser(user);
  }
}
