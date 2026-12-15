import { Column, Entity, JoinColumn, OneToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';

@Entity('notification_settings')
export class NotificationSettings {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'user_id', type: 'uuid', unique: true })
  userId!: string;

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  /** Extra recipients; when empty the owner's own e-mail is used. */
  @Column({ name: 'recipient_emails', type: 'text', array: true, default: () => "'{}'" })
  recipientEmails!: string[];

  @Column({ name: 'threshold_days', type: 'int', array: true, default: () => "'{30,14,7}'" })
  thresholdDays!: number[];

  @Column({ type: 'boolean', default: true })
  enabled!: boolean;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
