import { Column, Entity, PrimaryColumn } from 'typeorm';
import type { MfaMethod } from './user.entity';

/**
 * Two-factor secrets and counters. Kept apart from `users`, whose rows are returned by the API,
 * so nothing here can leak through a user list. Only MfaService reads this table.
 */
@Entity('user_mfa')
export class UserMfa {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId!: string;

  /** AES-256-GCM encrypted base32 secret. */
  @Column({ name: 'totp_secret', type: 'text', nullable: true })
  totpSecret!: string | null;

  /** Time step of the last accepted TOTP code (replay protection). */
  @Column({ name: 'totp_last_step', type: 'int', nullable: true })
  totpLastStep!: number | null;

  /** Method being set up; becomes `users.mfa_method` only after a correct code. */
  @Column({ name: 'pending_method', type: 'varchar', length: 16, nullable: true })
  pendingMethod!: MfaMethod | null;

  @Column({ name: 'pending_secret', type: 'text', nullable: true })
  pendingSecret!: string | null;

  @Column({ name: 'email_code_hash', type: 'varchar', length: 64, nullable: true })
  emailCodeHash!: string | null;

  @Column({ name: 'email_code_sent_at', type: 'timestamptz', nullable: true })
  emailCodeSentAt!: Date | null;

  /** SHA-256 of the unused recovery codes. */
  @Column({ name: 'recovery_codes', type: 'text', array: true, default: () => "'{}'" })
  recoveryCodes!: string[];

  @Column({ name: 'failed_attempts', type: 'int', default: 0 })
  failedAttempts!: number;

  @Column({ name: 'locked_until', type: 'timestamptz', nullable: true })
  lockedUntil!: Date | null;
}
