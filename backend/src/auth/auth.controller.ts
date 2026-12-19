import { Body, Controller, Get, HttpCode, Post, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import type { Response } from 'express';
import { AuthUser, CurrentUser, Public } from '../common/decorators';
import { AuthService, Session } from './auth.service';
import { NoSessionRenewal } from './session-renewal.interceptor';
import { SESSION_COOKIE, isCookieSecure, sessionCookieOptions, setSessionCookie } from './session-cookie';

export class RegisterDto {
  @IsEmail() @MaxLength(255) email!: string;
  @IsString() @MinLength(10, { message: 'Hasło musi mieć co najmniej 10 znaków' }) @MaxLength(128) password!: string;
}

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MaxLength(128) password!: string;
}

@Controller('auth')
export class AuthController {
  private readonly secureCookie: boolean;

  constructor(private readonly auth: AuthService, config: ConfigService) {
    this.secureCookie = isCookieSecure(config.get<string>('COOKIE_SECURE'));
  }

  /** The JWT goes only into the HttpOnly cookie; the body carries the user, never the token. */
  private startSession(res: Response, s: Session) {
    setSessionCookie(res, s.accessToken, s.maxAgeMs, this.secureCookie);
    return { user: s.user };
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
    return this.startSession(res, await this.auth.login(dto.email, dto.password));
  }

  /** Public on purpose: an expired session must still be able to clear its cookie. Never renews the session. */
  @Public() @NoSessionRenewal() @Post('logout') @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(SESSION_COOKIE, sessionCookieOptions(this.secureCookie));
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}
