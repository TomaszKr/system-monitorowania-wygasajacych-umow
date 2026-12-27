import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { MfaModule } from '../mfa/mfa.module';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { MfaController } from './mfa.controller';
import { SessionRenewalInterceptor } from './session-renewal.interceptor';
import { DEFAULT_IDLE_TIMEOUT } from './session-renewal';

@Module({
  imports: [
    UsersModule,
    MfaModule,
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (c: ConfigService) => ({
        secret: c.getOrThrow<string>('JWT_SECRET'),
        // Idle timeout of a session: an active user's token is renewed (SessionRenewalInterceptor) up to SESSION_MAX_AGE.
        signOptions: { expiresIn: (c.get<string>('JWT_EXPIRES_IN') || DEFAULT_IDLE_TIMEOUT) as any },
      }),
    }),
  ],
  controllers: [AuthController, MfaController],
  providers: [AuthService, JwtStrategy, { provide: APP_INTERCEPTOR, useClass: SessionRenewalInterceptor }],
})
export class AuthModule {}
