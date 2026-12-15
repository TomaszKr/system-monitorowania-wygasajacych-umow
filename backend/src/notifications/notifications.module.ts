import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Contract, NotificationLog, NotificationSettings, User } from '../database/entities';
import { MailModule } from '../mail/mail.module';
import { NotificationEngineService } from './notification-engine.service';
import { NotificationsController } from './notifications.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Contract, NotificationSettings, NotificationLog, User]), MailModule],
  controllers: [NotificationsController],
  providers: [NotificationEngineService],
})
export class NotificationsModule {}
