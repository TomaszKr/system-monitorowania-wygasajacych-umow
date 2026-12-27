import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as QRCode from 'qrcode';
import { DataSource, EntityManager } from 'typeorm';
import { AuditService } from '../common/audit.service';
import { User, UserMfa } from '../database/entities';
import type { MfaMethod } from '../database/entities/user.entity';
import { MailService, renderCodeMail } from '../mail/mail.service';
import { decryptSecret, deriveKey, encryptSecret, generateEmailCode, generateRecoveryCodes, hashEmailCode, hashRecoveryCode, normalizeCode } from './mfa-crypto';
import { generateTotpSecret, matchTotpStep, otpauthUrl } from './totp';

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;
export const EMAIL_CODE_TTL_MIN = 10;
/** A new e-mail code is sent at most this often; until then the previous one stays valid. */
export const EMAIL_RESEND_SEC = 60;

const ISSUER = 'Monitor umów';

type Check = 'ok' | 'invalid' | 'used' | 'unreadable';

export type SetupStart =
  | { method: 'totp'; secret: string; otpauthUrl: string; qrDataUrl: string }
  | { method: 'email'; codeSent: boolean };

@Injectable()
export class MfaService {
  private readonly log = new Logger(MfaService.name);
  private readonly secretKey: Buffer;
  private readonly emailKey: Buffer;

  constructor(private readonly db: DataSource, private readonly mail: MailService, private readonly audit: AuditService, config: ConfigService) {
    const master = config.get<string>('MFA_ENCRYPTION_KEY') || config.getOrThrow<string>('JWT_SECRET');
    this.secretKey = deriveKey(master, 'totp-secret');
    this.emailKey = deriveKey(master, 'email-code');
  }

  /** Runs `fn` with the account's 2FA row locked, so parallel guesses are counted one by one. */
  private locked<T>(userId: string, fn: (row: UserMfa, em: EntityManager) => Promise<T>): Promise<T> {
    return this.db.transaction(async (em) => {
      await em.createQueryBuilder().insert().into(UserMfa).values({ userId }).orIgnore().execute();
      const row = await em.findOneOrFail(UserMfa, { where: { userId }, lock: { mode: 'pessimistic_write' } });
      return fn(row, em);
    });
  }

  private static isLocked = (row: UserMfa) => !!row.lockedUntil && row.lockedUntil.getTime() > Date.now();

  /**
   * One guess (code or password) counted against the account: after MAX_FAILED_ATTEMPTS failures
   * the account's 2FA is locked for LOCK_MINUTES. `check` may change the row; it is saved with the counter.
   * The outcome is thrown only after the commit, otherwise a rollback would undo the counter.
   */
  private async attempt(userId: string, message: string, check: (row: UserMfa, em: EntityManager) => Promise<Check>): Promise<void> {
    const result = await this.locked(userId, async (row, em) => {
      if (MfaService.isLocked(row)) return 'locked' as const;
      const outcome = await check(row, em);
      let lockedNow = false;
      if (outcome === 'ok') {
        row.failedAttempts = 0;
        row.lockedUntil = null;
      } else if (outcome === 'invalid') {
        row.failedAttempts += 1;
        if (row.failedAttempts >= MAX_FAILED_ATTEMPTS) {
          row.failedAttempts = 0;
          row.lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60_000);
          lockedNow = true;
        }
      }
      await em.save(UserMfa, row);
      return lockedNow ? ('lockedNow' as const) : outcome;
    });
    switch (result) {
      case 'ok':
        return;
      case 'lockedNow':
        await this.audit.record(userId, '2fa_locked', 'user', userId);
      // falls through
      case 'locked':
        throw new HttpException(`Zbyt wiele błędnych prób. Spróbuj ponownie za ${LOCK_MINUTES} minut.`, HttpStatus.TOO_MANY_REQUESTS);
      case 'used':
        throw new BadRequestException('Ten kod został już użyty. Poczekaj na następny kod w aplikacji.');
      case 'unreadable':
        throw new HttpException('Nie można odczytać klucza aplikacji uwierzytelniającej. Użyj kodu odzyskiwania albo skontaktuj się z administratorem.', HttpStatus.SERVICE_UNAVAILABLE);
      default:
        throw new BadRequestException(message);
    }
  }

  private checkTotp(row: UserMfa, encrypted: string | null, code: string): Check {
    if (!encrypted) return 'invalid';
    let secret: string;
    try {
      secret = decryptSecret(encrypted, this.secretKey, row.userId);
    } catch {
      this.log.error(`Nie można odszyfrować klucza TOTP konta ${row.userId} (zmieniono MFA_ENCRYPTION_KEY lub JWT_SECRET?)`);
      return 'unreadable';
    }
    const step = matchTotpStep(secret, code, Date.now());
    if (step === null) return 'invalid';
    if (row.totpLastStep !== null && step <= row.totpLastStep) return 'used';
    row.totpLastStep = step;
    return 'ok';
  }

  private checkEmailCode(row: UserMfa, code: string): Check {
    const fresh = row.emailCodeSentAt && Date.now() - row.emailCodeSentAt.getTime() < EMAIL_CODE_TTL_MIN * 60_000;
    if (!fresh || row.emailCodeHash !== hashEmailCode(code, this.emailKey, row.userId)) return 'invalid';
    row.emailCodeHash = null; // single use
    row.emailCodeSentAt = null;
    return 'ok';
  }

  /** Counts wrong passwords given to 2FA settings together with wrong codes. */
  confirmPassword(userId: string, verify: () => Promise<boolean>) {
    return this.attempt(userId, 'Nieprawidłowe hasło', async () => ((await verify()) ? 'ok' : 'invalid'));
  }

  /**
   * Sends a new e-mail code unless one went out less than EMAIL_RESEND_SEC ago (that one is still valid).
   * Returns false when the mail server refused the message.
   */
  async sendEmailCode(user: Pick<User, 'id' | 'email'>): Promise<boolean> {
    const code = generateEmailCode();
    const hash = hashEmailCode(code, this.emailKey, user.id);
    const due = await this.locked(user.id, async (row, em) => {
      if (MfaService.isLocked(row)) return false;
      if (row.emailCodeHash && row.emailCodeSentAt && Date.now() - row.emailCodeSentAt.getTime() < EMAIL_RESEND_SEC * 1000) return false;
      row.emailCodeHash = hash;
      row.emailCodeSentAt = new Date();
      await em.save(UserMfa, row);
      return true;
    });
    if (!due) return true;
    try {
      await this.mail.send([user.email], renderCodeMail(code, EMAIL_CODE_TTL_MIN));
      return true;
    } catch {
      // Already logged by MailService. Forget the undelivered code, so "send again" works at once.
      await this.db.getRepository(UserMfa).update({ userId: user.id, emailCodeHash: hash }, { emailCodeHash: null, emailCodeSentAt: null });
      return false;
    }
  }

  /** Starts setting up a method; the current one (if any) stays active until `enable` gets a correct code. */
  async startSetup(user: Pick<User, 'id' | 'email'>, method: MfaMethod): Promise<SetupStart> {
    const secret = method === 'totp' ? generateTotpSecret() : null;
    await this.locked(user.id, async (row, em) => {
      row.pendingMethod = method;
      row.pendingSecret = secret && encryptSecret(secret, this.secretKey, user.id);
      await em.save(UserMfa, row);
    });
    if (!secret) return { method: 'email', codeSent: await this.sendEmailCode(user) };
    const url = otpauthUrl(ISSUER, user.email, secret);
    return { method: 'totp', secret, otpauthUrl: url, qrDataUrl: await QRCode.toDataURL(url, { margin: 4, width: 240 }) };
  }

  /** Confirms the pending method with a code. Returns the recovery codes (shown once) and the updated user. */
  async enable(userId: string, input: string): Promise<{ recoveryCodes: string[]; user: User }> {
    const code = normalizeCode(input);
    const recoveryCodes = generateRecoveryCodes();
    await this.attempt(userId, 'Nieprawidłowy lub nieaktualny kod', async (row, em) => {
      if (!row.pendingMethod) return 'invalid';
      const method = row.pendingMethod;
      const activeLastStep = row.totpLastStep;
      if (method === 'totp') row.totpLastStep = null; // a new secret has its own history
      const result = method === 'totp' ? this.checkTotp(row, row.pendingSecret, code) : this.checkEmailCode(row, code);
      if (result !== 'ok') {
        row.totpLastStep = activeLastStep; // the active secret keeps its replay protection
        return result;
      }
      row.totpSecret = row.pendingSecret;
      row.pendingMethod = null;
      row.pendingSecret = null;
      row.recoveryCodes = recoveryCodes.map(hashRecoveryCode);
      await em.update(User, userId, { mfaMethod: method, mfaEnabledAt: new Date() });
      return 'ok';
    });
    const user = await this.db.getRepository(User).findOneByOrFail({ id: userId });
    await this.audit.record(userId, '2fa_enable', 'user', userId, { method: user.mfaMethod });
    return { recoveryCodes, user };
  }

  /** Second step of the login: a code of the active method or a recovery code. */
  async verifyLogin(userId: string, input: string): Promise<User> {
    const code = normalizeCode(input);
    let recoveryUsed = false;
    let method: MfaMethod | null = null;
    await this.attempt(userId, 'Nieprawidłowy lub nieaktualny kod', async (row, em) => {
      method = (await em.findOneBy(User, { id: userId }))?.mfaMethod ?? null;
      if (!method) return 'invalid';
      if (/^\d{6}$/.test(code)) return method === 'totp' ? this.checkTotp(row, row.totpSecret, code) : this.checkEmailCode(row, code);
      const hash = hashRecoveryCode(code);
      if (!row.recoveryCodes.includes(hash)) return 'invalid';
      row.recoveryCodes = row.recoveryCodes.filter((h) => h !== hash);
      recoveryUsed = true;
      return 'ok';
    });
    if (recoveryUsed) await this.audit.record(userId, '2fa_recovery_code_used', 'user', userId);
    const user = await this.db.getRepository(User).findOneBy({ id: userId });
    if (!user) throw new UnauthorizedException();
    return user;
  }

  async recoveryCodesLeft(userId: string): Promise<number> {
    return (await this.db.getRepository(UserMfa).findOneBy({ userId }))?.recoveryCodes.length ?? 0;
  }

  async regenerateRecoveryCodes(userId: string): Promise<string[]> {
    const codes = generateRecoveryCodes();
    await this.locked(userId, async (row, em) => {
      row.recoveryCodes = codes.map(hashRecoveryCode);
      await em.save(UserMfa, row);
    });
    await this.audit.record(userId, '2fa_recovery_codes_regenerate', 'user', userId);
    return codes;
  }

  /** Removes the method and every secret (the user turning 2FA off, or an administrator after a lost phone). */
  async clear(userId: string, actorId: string, action: '2fa_disable' | '2fa_reset'): Promise<void> {
    await this.locked(userId, async (row, em) => {
      await em.update(User, userId, { mfaMethod: null, mfaEnabledAt: null });
      await em.delete(UserMfa, { userId: row.userId });
    });
    await this.audit.record(actorId, action, 'user', userId);
  }
}
