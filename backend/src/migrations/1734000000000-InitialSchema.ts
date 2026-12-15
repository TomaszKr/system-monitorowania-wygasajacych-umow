import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1734000000000 implements MigrationInterface {
  name = 'InitialSchema1734000000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email varchar(255) NOT NULL UNIQUE,
      password_hash varchar(255) NOT NULL,
      role varchar(16) NOT NULL DEFAULT 'user' CHECK (role IN ('admin','user')),
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE TABLE contracts (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title varchar(200) NOT NULL,
      counterparty varchar(200) NOT NULL,
      description text,
      start_date date,
      end_date date NOT NULL,
      responsible_person varchar(200) NOT NULL,
      responsible_email varchar(255),
      owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (start_date IS NULL OR start_date <= end_date)
    )`);
    await q.query(`CREATE INDEX idx_contracts_end_date ON contracts (end_date)`);
    await q.query(`CREATE INDEX idx_contracts_owner ON contracts (owner_id)`);
    await q.query(`CREATE TABLE notification_settings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      recipient_emails text[] NOT NULL DEFAULT '{}',
      threshold_days int[] NOT NULL DEFAULT '{30,14,7}',
      enabled boolean NOT NULL DEFAULT true,
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE TABLE notification_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      contract_id uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
      end_date date NOT NULL,
      threshold_days int NOT NULL,
      recipients text[] NOT NULL DEFAULT '{}',
      status varchar(16) NOT NULL CHECK (status IN ('pending','sent','failed')),
      error text,
      sent_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT uq_notification_contract_end_threshold UNIQUE (contract_id, end_date, threshold_days)
    )`);
    await q.query(`CREATE TABLE audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id uuid REFERENCES users(id) ON DELETE SET NULL,
      action varchar(64) NOT NULL,
      entity varchar(64) NOT NULL,
      entity_id uuid,
      details jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE INDEX idx_audit_logs_created_at ON audit_logs (created_at)`);
  }

  async down(q: QueryRunner): Promise<void> {
    for (const t of ['audit_logs', 'notification_logs', 'notification_settings', 'contracts', 'users']) {
      await q.query(`DROP TABLE IF EXISTS ${t}`);
    }
  }
}
