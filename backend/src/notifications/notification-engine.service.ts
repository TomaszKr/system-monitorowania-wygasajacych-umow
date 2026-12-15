import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { daysBetween, pickThreshold, todayIso } from '../common/dates';
import { Contract, NotificationLog, NotificationSettings, User } from '../database/entities';
import { MailService, renderExpiryMail } from '../mail/mail.service';

export interface RunResult {
  checked: number;
  sent: number;
  failed: number;
  skipped: number;
}

export const DEFAULT_THRESHOLDS = [30, 14, 7];

@Injectable()
export class NotificationEngineService {
  private readonly log = new Logger(NotificationEngineService.name);
  private readonly tz: string;
  private running = false;

  constructor(
    @InjectRepository(Contract) private readonly contracts: Repository<Contract>,
    @InjectRepository(NotificationSettings) private readonly settings: Repository<NotificationSettings>,
    @InjectRepository(NotificationLog) private readonly logs: Repository<NotificationLog>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly mail: MailService,
    config: ConfigService,
  ) {
    this.tz = config.get<string>('TZ') ?? 'UTC';
  }

  /** Runs once a day (schedule overridable via CRON_SCHEDULE; default 08:00 in the configured TZ). */
  @Cron(process.env.CRON_SCHEDULE ?? '0 8 * * *', { name: 'contract-expiry', timeZone: process.env.TZ ?? 'UTC' })
  async scheduled() {
    try {
      const r = await this.run();
      this.log.log(`Sprawdzenie zakończone: ${JSON.stringify(r)}`);
    } catch (err) {
      this.log.error(`Sprawdzenie umów nie powiodło się: ${(err as Error).message}`);
    }
  }

  /**
   * Finds contracts that reached an alert threshold and sends one e-mail per (contract, end date, threshold).
   * Idempotent: reruns the same day (or later) never duplicate an already sent alert; failed ones are retried.
   */
  async run(today: string = todayIso(this.tz)): Promise<RunResult> {
    if (this.running) return { checked: 0, sent: 0, failed: 0, skipped: 0 };
    this.running = true;
    try {
      const result: RunResult = { checked: 0, sent: 0, failed: 0, skipped: 0 };
      const rows = await this.contracts.find({ where: {}, relations: { owner: true }, order: { endDate: 'ASC' } });
      for (const c of rows) {
        if (daysBetween(today, c.endDate) < 0) continue;
        result.checked++;
        const s = (await this.settings.findOne({ where: { userId: c.ownerId } })) ?? null;
        if (s && !s.enabled) {
          result.skipped++;
          continue;
        }
        const daysLeft = daysBetween(today, c.endDate);
        const threshold = pickThreshold(daysLeft, s?.thresholdDays?.length ? s.thresholdDays : DEFAULT_THRESHOLDS);
        if (threshold === null) continue;

        const recipients = [...new Set([...(s?.recipientEmails?.length ? s.recipientEmails : [c.owner.email]), ...(c.responsibleEmail ? [c.responsibleEmail] : [])].map((e) => e.toLowerCase()))];

        const key = { contractId: c.id, endDate: c.endDate, thresholdDays: threshold };
        const inserted = await this.logs.createQueryBuilder().insert().values({ ...key, recipients, status: 'pending' }).orIgnore().execute();
        if (!inserted.raw?.length) {
          const existing = await this.logs.findOneOrFail({ where: key });
          if (existing.status !== 'failed') {
            result.skipped++;
            continue;
          }
          await this.logs.update(existing.id, { status: 'pending', recipients, error: null });
        }

        try {
          await this.mail.send(recipients, renderExpiryMail({ title: c.title, counterparty: c.counterparty, endDate: c.endDate, daysLeft, responsiblePerson: c.responsiblePerson }));
          await this.logs.update(key, { status: 'sent', sentAt: new Date(), error: null });
          result.sent++;
        } catch (err) {
          await this.logs.update(key, { status: 'failed', error: (err as Error).message.slice(0, 1000) });
          result.failed++;
        }
      }
      return result;
    } finally {
      this.running = false;
    }
  }
}
