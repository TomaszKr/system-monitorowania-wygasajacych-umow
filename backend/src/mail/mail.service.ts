import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface ExpiryMailData {
  title: string;
  counterparty: string;
  endDate: string;
  daysLeft: number;
  responsiblePerson: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Renders the HTML + text bodies of an expiry alert. All dynamic values are HTML-escaped. */
export function renderExpiryMail(d: ExpiryMailData): { subject: string; html: string; text: string } {
  const when = d.daysLeft === 0 ? 'dzisiaj' : d.daysLeft === 1 ? 'jutro' : `za ${d.daysLeft} dni`;
  const subject = `Umowa „${d.title}” wygasa ${when}`;
  const html = `<!doctype html><html lang="pl"><body style="font-family:Arial,sans-serif;color:#1f2937">
<h2 style="margin:0 0 12px">Umowa wygasa ${esc(when)}</h2>
<table cellpadding="6" style="border-collapse:collapse">
<tr><td><b>Umowa</b></td><td>${esc(d.title)}</td></tr>
<tr><td><b>Kontrahent</b></td><td>${esc(d.counterparty)}</td></tr>
<tr><td><b>Data wygaśnięcia</b></td><td>${esc(d.endDate)}</td></tr>
<tr><td><b>Osoba odpowiedzialna</b></td><td>${esc(d.responsiblePerson)}</td></tr>
</table>
<p style="color:#6b7280">Wiadomość wygenerowana automatycznie przez System Monitorowania Wygasających Umów.</p>
</body></html>`;
  const text = `Umowa wygasa ${when}\nUmowa: ${d.title}\nKontrahent: ${d.counterparty}\nData wygaśnięcia: ${d.endDate}\nOsoba odpowiedzialna: ${d.responsiblePerson}\n`;
  return { subject, html, text };
}

/** One-time login code. The code is not in the subject, which shows up in notifications on a locked phone. */
export function renderCodeMail(code: string, ttlMin: number): { subject: string; html: string; text: string } {
  const subject = 'Kod logowania do Monitora umów';
  const html = `<!doctype html><html lang="pl"><body style="font-family:Arial,sans-serif;color:#1f2937">
<h2 style="margin:0 0 12px">Kod logowania</h2>
<p style="font-size:28px;letter-spacing:6px;font-weight:bold">${esc(code)}</p>
<p>Kod jest ważny ${ttlMin} minut i można go użyć tylko raz.</p>
<p style="color:#6b7280">Jeśli to nie Ty się logujesz, ktoś zna Twoje hasło. Nie podawaj nikomu kodu i powiadom administratora.</p>
</body></html>`;
  const text = `Kod logowania: ${code}\nKod jest ważny ${ttlMin} minut i można go użyć tylko raz.\nJeśli to nie Ty się logujesz, ktoś zna Twoje hasło. Nie podawaj nikomu kodu i powiadom administratora.\n`;
  return { subject, html, text };
}

@Injectable()
export class MailService {
  private readonly log = new Logger(MailService.name);
  private readonly transport: Transporter;
  private readonly from: string;

  constructor(config: ConfigService) {
    const user = config.get<string>('SMTP_USER');
    this.transport = nodemailer.createTransport({
      host: config.get<string>('SMTP_HOST') ?? 'localhost',
      port: Number(config.get<string>('SMTP_PORT') ?? 587),
      secure: config.get<string>('SMTP_SECURE') === 'true',
      auth: user ? { user, pass: config.get<string>('SMTP_PASS') } : undefined,
      connectionTimeout: 10_000,
      socketTimeout: 20_000,
    });
    this.from = config.get<string>('MAIL_FROM') ?? user ?? 'umowy@localhost';
  }

  /** Sends one message; throws on failure so the caller can record it. */
  async send(to: string[], mail: { subject: string; html: string; text: string }): Promise<void> {
    try {
      await this.transport.sendMail({ from: this.from, to, ...mail });
    } catch (err) {
      this.log.error(`Wysyłka e-mail do ${to.join(', ')} nie powiodła się: ${(err as Error).message}`);
      throw err;
    }
  }
}
