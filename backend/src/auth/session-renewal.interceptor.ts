import { CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { AuthUser } from '../common/decorators';
import { AuthService } from './auth.service';
import { fromSessionCookie, hasBearer, isCookieSecure, setSessionCookie, setSessionExpiresHeader } from './session-cookie';

export const NO_SESSION_RENEWAL = 'noSessionRenewal';
/**
 * Marks a handler that must never re-issue the session cookie: logout (clears it) and the
 * session status check the countdown uses (otherwise the timer itself would keep the session alive).
 */
export const NoSessionRenewal = () => SetMetadata(NO_SESSION_RENEWAL, true);

/**
 * Global interceptor (runs after JwtAuthGuard). For a request authenticated by the `cm_session` cookie:
 * - sets a fresh cookie (every action restarts the idle clock, see `shouldRenew`), unless @NoSessionRenewal;
 * - always reports the seconds left in `X-Session-Expires-In`, which drives the countdown in the SPA.
 * The browser applies Set-Cookie from XHR responses too, so the SPA needs no token handling.
 */
@Injectable()
export class SessionRenewalInterceptor implements NestInterceptor {
  private readonly secureCookie: boolean;

  constructor(private readonly auth: AuthService, private readonly reflector: Reflector, config: ConfigService) {
    this.secureCookie = isCookieSecure(config.get<string>('COOKIE_SECURE'));
  }

  intercept(ctx: ExecutionContext, next: CallHandler) {
    if (ctx.getType() === 'http') this.handleSession(ctx);
    return next.handle();
  }

  private handleSession(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    // Only sessions authenticated by the cookie: req.user is set by JwtStrategy (absent on @Public routes),
    // and with a cookie and no Bearer header the cookie is the token that was verified.
    if (!req.user || hasBearer(req)) return;
    const token = fromSessionCookie(req);
    if (!token) return;
    const res = ctx.switchToHttp().getResponse<Response>();
    const noRenewal = this.reflector.getAllAndOverride<boolean>(NO_SESSION_RENEWAL, [ctx.getHandler(), ctx.getClass()]);
    const session = noRenewal ? null : this.auth.renew(token, req.user);
    if (session) {
      setSessionCookie(res, session.accessToken, session.maxAgeMs, this.secureCookie);
      setSessionExpiresHeader(res, session.maxAgeMs / 1000);
    } else {
      setSessionExpiresHeader(res, this.auth.expiresInSec(token));
    }
  }
}
