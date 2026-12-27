import { Module } from '@nestjs/common';
import { MailModule } from '../mail/mail.module';
import { MfaService } from './mfa.service';

@Module({ imports: [MailModule], providers: [MfaService], exports: [MfaService] })
export class MfaModule {}
