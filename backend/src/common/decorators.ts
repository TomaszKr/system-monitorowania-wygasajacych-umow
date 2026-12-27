import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { MfaMethod, User, UserRole } from '../database/entities/user.entity';

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Marks handlers a user may call before choosing the second factor an administrator requires. */
export const ALLOW_WITHOUT_MFA = 'allowWithoutMfa';
export const AllowWithoutMfa = () => SetMetadata(ALLOW_WITHOUT_MFA, true);

export const ROLES = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES, roles);

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  mfaMethod: MfaMethod | null;
  mfaRequired: boolean;
  /** Required but not set up yet: everything except @AllowWithoutMfa handlers is refused (MfaSetupGuard). */
  mfaSetupRequired: boolean;
}

export const toAuthUser = (u: User): AuthUser => ({
  id: u.id,
  email: u.email,
  role: u.role,
  mfaMethod: u.mfaMethod,
  mfaRequired: u.mfaRequired,
  mfaSetupRequired: u.mfaRequired && !u.mfaMethod,
});

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest().user;
});
