import { Body, Controller, Get, HttpCode, Post, Put } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsEmail, IsInt, IsOptional, Max, Min } from 'class-validator';
import { Repository } from 'typeorm';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { NotificationLog, NotificationSettings } from '../database/entities';
import { NotificationEngineService } from './notification-engine.service';

export class UpdateSettingsDto {
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ArrayUnique() @IsEmail({}, { each: true }) recipientEmails?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsInt({ each: true }) @Min(0, { each: true }) @Max(365, { each: true }) thresholdDays?: number[];
  @IsOptional() @IsBoolean() enabled?: boolean;
}

@Controller('notifications')
export class NotificationsController {
  constructor(
    @InjectRepository(NotificationSettings) private readonly settings: Repository<NotificationSettings>,
    @InjectRepository(NotificationLog) private readonly logs: Repository<NotificationLog>,
    private readonly engine: NotificationEngineService,
  ) {}

  private async current(userId: string) {
    return (await this.settings.findOne({ where: { userId } })) ?? (await this.settings.save(this.settings.create({ userId })));
  }

  @Get('settings')
  get(@CurrentUser() user: AuthUser) {
    return this.current(user.id);
  }

  @Put('settings')
  async update(@Body() dto: UpdateSettingsDto, @CurrentUser() user: AuthUser) {
    const s = await this.current(user.id);
    if (dto.recipientEmails) s.recipientEmails = dto.recipientEmails.map((e) => e.toLowerCase());
    if (dto.thresholdDays) s.thresholdDays = [...dto.thresholdDays].sort((a, b) => b - a);
    if (dto.enabled !== undefined) s.enabled = dto.enabled;
    return this.settings.save(s);
  }

  /** Manual trigger of the daily check (admin only). */
  @Post('run') @HttpCode(200) @Roles('admin')
  run() {
    return this.engine.run();
  }

  @Get('logs') @Roles('admin')
  history() {
    return this.logs.find({ order: { sentAt: 'DESC' }, take: 100 });
  }
}
