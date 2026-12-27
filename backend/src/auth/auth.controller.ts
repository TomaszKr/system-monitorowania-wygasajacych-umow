import { Body, Controller, Get, HttpCode, Post, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import type { Response } from 'express';
import { AllowWithoutMfa, AuthUser, CurrentUser, Public } from '../common/decorators';
import { AuthService, Session } from './auth.service';
import { NoSessionRenewal } from './session-renewal.interceptor';
import { clearChallengeCookie, setChallengeCookie, SESSION_COOKIE, SESSION_EXPIRES_HEADER, isCookieSecure, sessionCookieOptions, setSessionCookie, setSessionExpiresHeader } from './session-cookie';

export class RegisterDto {
  @IsEmail() @MaxLength(255) email!: string;
  @IsString() @MinLength(10, { message: 'Hasło musi mieć co najmniej 10 znaków' }) @MaxLength(128) password!: string;
}

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MaxLength(128) password!: string;
}

@AllowWithoutMfa()
@Controller('auth')
export class AuthController {
  private readonly secureCookie: boolean;

  constructor(private readonly auth: AuthService, config: ConfigService) {
    this.secureCookie = isCookieSecure(config.get<string>('COOKIE_SECURE'));
  }

  /** The JWT goes only into the HttpOnly cookie; the body carries the user, never the token. */
  private startSession(res: Response, s: Session) {
    setSessionCookie(res, s.accessToken, s.maxAgeMs, this.secureCookie);
    setSessionExpiresHeader(res, s.maxAgeMs / 1000);
    return { user: s.user };
  }

  /** Seconds left, as already reported by SessionRenewalInterceptor for this response. */
  private static expiresIn(res: Response) {
    return { expiresIn: Number(res.getHeader(SESSION_EXPIRES_HEADER) ?? 0) };
  }

  @Public() @Get('status')
  status() {
    return this.auth.status();
  }

  @Public() @Post('register')
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response) {
    return this.startSession(res, await this.auth.register(dto.email, dto.password));
  }

  @Public() @Post('login') @HttpCode(200)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.login(dto.email, dto.password);
    if (!('challengeToken' in result)) return this.startSession(res, result);
    // Password accepted, second factor pending: the challenge goes into its own HttpOnly cookie.
    setChallengeCookie(res, result.challengeToken, result.maxAgeMs, this.secureCookie);
    return { mfa: { method: result.method, codeSent: result.codeSent } };
  }

  /** Public on purpose: an expired session must still be able to clear its cookie. Never renews the session. */
  @Public() @NoSessionRenewal() @Post('logout') @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions(this.secureCookie));
    clearChallengeCookie(res, this.secureCookie);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  /**
   * Time left in the session WITHOUT extending it: the countdown checks this before signing out,
   * so another tab's activity is taken into account, while the timer itself never keeps a session alive.
   */
  @NoSessionRenewal() @Get('session')
  session(@Res({ passthrough: true }) res: Response) {
    return AuthController.expiresIn(res);
  }

  /** "Odśwież sesję": an explicit action; like any other authenticated request it restarts the idle clock. */
  @Post('refresh') @HttpCode(200)
  refresh(@Res({ passthrough: true }) res: Response) {
    return AuthController.expiresIn(res);
  }
}
