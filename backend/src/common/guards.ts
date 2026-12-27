import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { ALLOW_WITHOUT_MFA, AuthUser, IS_PUBLIC, ROLES } from './decorators';
import type { UserRole } from '../database/entities/user.entity';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }
  canActivate(ctx: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    return isPublic ? true : super.canActivate(ctx);
  }
}

/** Stable code the SPA reacts to (the message is for people). */
export const MFA_SETUP_REQUIRED = 'MFA_SETUP_REQUIRED';

/**
 * Enforces the per-account 2FA requirement on the server. The flags come from the DB on every request
 * (JwtStrategy), so an administrator's change applies at once, also to sessions that are already open.
 */
@Injectable()
export class MfaSetupGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const user: AuthUser | undefined = ctx.switchToHttp().getRequest().user;
    if (!user?.mfaSetupRequired) return true;
    if (this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_MFA, [ctx.getHandler(), ctx.getClass()])) return true;
    throw new ForbiddenException({ statusCode: 403, code: MFA_SETUP_REQUIRED, message: 'Najpierw ustaw logowanie dwuetapowe', error: 'Forbidden' });
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<UserRole[]>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (!roles?.length) return true;
    const user = ctx.switchToHttp().getRequest().user;
    if (!user || !roles.includes(user.role)) throw new ForbiddenException('Brak uprawnień');
    return true;
  }
}
