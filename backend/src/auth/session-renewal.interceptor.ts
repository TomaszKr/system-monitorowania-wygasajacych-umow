import { CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { AuthUser } from '../common/decorators';
import { AuthService } from './auth.service';
import { fromSessionCookie, hasBearer, isCookieSecure, setSessionCookie } from './session-cookie';

export const NO_SESSION_RENEWAL = 'noSessionRenewal';
/** Marks a handler that must never re-issue the session cookie (e.g. logout, which clears it). */
export const NoSessionRenewal = () => SetMetadata(NO_SESSION_RENEWAL, true);

/**
 * Global interceptor (runs after JwtAuthGuard): when the request was authenticated by the
 * `cm_session` cookie and the token is past half of its lifetime, sets a fresh cookie on the response.
 * The browser applies Set-Cookie from XHR responses too, so the SPA needs no refresh logic.
 */
@Injectable()
export class SessionRenewalInterceptor implements NestInterceptor {
  private readonly secureCookie: boolean;

  constructor(private readonly auth: AuthService, private readonly reflector: Reflector, config: ConfigService) {
    this.secureCookie = isCookieSecure(config.get<string>('COOKIE_SECURE'));
  }

  intercept(ctx: ExecutionContext, next: CallHandler) {
    if (ctx.getType() === 'http') this.renewIfDue(ctx);
    return next.handle();
  }

  private renewIfDue(ctx: ExecutionContext) {
    if (this.reflector.getAllAndOverride<boolean>(NO_SESSION_RENEWAL, [ctx.getHandler(), ctx.getClass()])) return;
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    // Only sessions authenticated by the cookie: req.user is set by JwtStrategy (absent on @Public routes),
    // and with a cookie and no Bearer header the cookie is the token that was verified.
    if (!req.user || hasBearer(req)) return;
    const token = fromSessionCookie(req);
    if (!token) return;
    const session = this.auth.renew(token, req.user);
    if (session) setSessionCookie(ctx.switchToHttp().getResponse<Response>(), session.accessToken, session.maxAgeMs, this.secureCookie);
  }
}
