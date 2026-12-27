import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { Request, Response } from 'express';
import { AllowWithoutMfa, AuthUser, CurrentUser, Public } from '../common/decorators';
import type { MfaMethod, User } from '../database/entities/user.entity';
import { MfaService } from '../mfa/mfa.service';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { NoSessionRenewal } from './session-renewal.interceptor';
import { fromChallengeCookie, isCookieSecure, setSessionCookie, setSessionExpiresHeader, clearChallengeCookie } from './session-cookie';

export class MfaSetupDto {
  @IsIn(['totp', 'email']) method!: MfaMethod;
  @IsOptional() @IsString() @MaxLength(128) password?: string;
}

export class MfaCodeDto {
  @IsString() @MaxLength(64) code!: string;
}

export class PasswordDto {
  @IsString() @MaxLength(128) password!: string;
}

/** Two-factor authentication: the second login step (public, `cm_mfa` cookie) and the user's own settings. */
@AllowWithoutMfa()
@Controller('auth/2fa')
export class MfaController {
  private readonly secureCookie: boolean;

  constructor(private readonly auth: AuthService, private readonly mfa: MfaService, private readonly users: UsersService, config: ConfigService) {
    this.secureCookie = isCookieSecure(config.get<string>('COOKIE_SECURE'));
  }

  private async confirmPassword(user: AuthUser, password: string | undefined) {
    if (!password) throw new BadRequestException('Podaj hasło, aby zmienić ustawienia logowania dwuetapowego');
    const withHash = await this.users.findByEmailWithHash(user.email);
    await this.mfa.confirmPassword(user.id, async () => !!withHash && this.users.verifyPassword(password, withHash.passwordHash));
  }

  @Get()
  async status(@CurrentUser() user: AuthUser) {
    return { method: user.mfaMethod, required: user.mfaRequired, recoveryCodesLeft: await this.mfa.recoveryCodesLeft(user.id) };
  }

  /**
   * Step 1 of choosing a method. The password is needed except in the forced setup right after signing in:
   * a session left open must not be enough to swap the second factor.
   */
  @Post('setup') @HttpCode(200)
  async setup(@Body() dto: MfaSetupDto, @CurrentUser() user: AuthUser) {
    if (user.mfaMethod === 'email' && dto.method === 'email') throw new BadRequestException('Ta metoda jest już włączona');
    if (!user.mfaSetupRequired) await this.confirmPassword(user, dto.password);
    return this.mfa.startSetup(user, dto.method);
  }

  /** A change of the second factor ends all sessions (JwtStrategy); this one goes on with a new token and the same login time. */
  private continueSession(req: Request, res: Response, user: User) {
    const s = this.auth.reissue(req, user);
    setSessionCookie(res, s.accessToken, s.maxAgeMs, this.secureCookie);
    setSessionExpiresHeader(res, s.maxAgeMs / 1000);
    return s.user;
  }

  /** Step 2: a correct code activates the method. */
  @NoSessionRenewal() @Post('enable') @HttpCode(200)
  async enable(@Body() dto: MfaCodeDto, @CurrentUser() user: AuthUser, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { recoveryCodes, user: updated } = await this.mfa.enable(user.id, dto.code);
    return { user: this.continueSession(req, res, updated), recoveryCodes };
  }

  @NoSessionRenewal() @Post('disable') @HttpCode(200)
  async disable(@Body() dto: PasswordDto, @CurrentUser() user: AuthUser, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (user.mfaRequired) throw new ForbiddenException('Administrator wymaga logowania dwuetapowego dla tego konta. Możesz zmienić metodę, ale nie wyłączyć zabezpieczenia.');
    await this.confirmPassword(user, dto.password);
    await this.mfa.clear(user.id, user.id, '2fa_disable');
    return { user: this.continueSession(req, res, (await this.users.findById(user.id))!) };
  }

  @Post('recovery-codes') @HttpCode(200)
  async recoveryCodes(@Body() dto: PasswordDto, @CurrentUser() user: AuthUser) {
    if (!user.mfaMethod) throw new BadRequestException('Logowanie dwuetapowe nie jest włączone');
    await this.confirmPassword(user, dto.password);
    return { recoveryCodes: await this.mfa.regenerateRecoveryCodes(user.id) };
  }

  /** Second step of the login. Only now does the browser get a session. */
  @Public() @Post('verify') @HttpCode(200)
  async verify(@Body() dto: MfaCodeDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const s = await this.auth.completeLogin(fromChallengeCookie(req), dto.code);
    clearChallengeCookie(res, this.secureCookie);
    setSessionCookie(res, s.accessToken, s.maxAgeMs, this.secureCookie);
    setSessionExpiresHeader(res, s.maxAgeMs / 1000);
    return { user: s.user };
  }

  /** "Wyślij kod ponownie" on the login screen. */
  @Public() @Post('resend') @HttpCode(200)
  async resend(@Req() req: Request) {
    return { codeSent: await this.auth.resendCode(fromChallengeCookie(req)) };
  }
}
