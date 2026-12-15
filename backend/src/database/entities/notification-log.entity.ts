import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { Contract } from './contract.entity';

export type NotificationStatus = 'pending' | 'sent' | 'failed';

/** One row per (contract, end date, threshold): the deduplication key for alerts. */
@Entity('notification_logs')
@Unique('uq_notification_contract_end_threshold', ['contractId', 'endDate', 'thresholdDays'])
export class NotificationLog {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'contract_id', type: 'uuid' })
  contractId!: string;

  @ManyToOne(() => Contract, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'contract_id' })
  contract!: Contract;

  @Column({ name: 'end_date', type: 'date' })
  endDate!: string;

  @Column({ name: 'threshold_days', type: 'int' })
  thresholdDays!: number;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  recipients!: string[];

  @Column({ type: 'varchar', length: 16 })
  status!: NotificationStatus;

  @Column({ type: 'text', nullable: true })
  error!: string | null;

  @Column({ name: 'sent_at', type: 'timestamptz', default: () => 'now()' })
  sentAt!: Date;
}
