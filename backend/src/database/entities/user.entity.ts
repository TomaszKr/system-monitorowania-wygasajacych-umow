import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Contract } from './contract.entity';

export type UserRole = 'admin' | 'user';
/** Second login factor: an authenticator app (Google Authenticator) or a code sent by e-mail. */
export type MfaMethod = 'totp' | 'email';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  @Column({ name: 'password_hash', type: 'varchar', length: 255, select: false })
  passwordHash!: string;

  @Column({ type: 'varchar', length: 16, default: 'user' })
  role!: UserRole;

  /** Set by an administrator: the user must have a second factor before using the app. */
  @Column({ name: 'mfa_required', type: 'boolean', default: true })
  mfaRequired!: boolean;

  @Column({ name: 'mfa_method', type: 'varchar', length: 16, nullable: true })
  mfaMethod!: MfaMethod | null;

  /** Also the version of the second factor: sessions carry it (`mfa` claim) and end when it changes. */
  @Column({ name: 'mfa_enabled_at', type: 'timestamptz', nullable: true })
  mfaEnabledAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @OneToMany(() => Contract, (c) => c.owner)
  contracts!: Contract[];
}
