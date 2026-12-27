import { MigrationInterface, QueryRunner } from 'typeorm';

/** Additive only. Existing accounts get mfa_required = true: they choose a method at the next visit. */
export class TwoFactorAuth1735300000000 implements MigrationInterface {
  name = 'TwoFactorAuth1735300000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE users
      ADD COLUMN mfa_required boolean NOT NULL DEFAULT true,
      ADD COLUMN mfa_method varchar(16) CHECK (mfa_method IN ('totp','email')),
      ADD COLUMN mfa_enabled_at timestamptz,
      ADD CONSTRAINT chk_users_mfa_enabled CHECK ((mfa_method IS NULL) = (mfa_enabled_at IS NULL))`);
    await q.query(`CREATE TABLE user_mfa (
      user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      totp_secret text,
      totp_last_step int,
      pending_method varchar(16) CHECK (pending_method IN ('totp','email')),
      pending_secret text,
      email_code_hash varchar(64),
      email_code_sent_at timestamptz,
      recovery_codes text[] NOT NULL DEFAULT '{}',
      failed_attempts int NOT NULL DEFAULT 0,
      locked_until timestamptz
    )`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE IF EXISTS user_mfa');
    await q.query('ALTER TABLE users DROP COLUMN mfa_required, DROP COLUMN mfa_method, DROP COLUMN mfa_enabled_at');
  }
}
