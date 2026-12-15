import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { User } from './user.entity';

@Entity('contracts')
export class Contract {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 200 })
  title!: string;

  @Column({ type: 'varchar', length: 200 })
  counterparty!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  /** ISO date (YYYY-MM-DD), no time zone. */
  @Column({ name: 'start_date', type: 'date', nullable: true })
  startDate!: string | null;

  @Index('idx_contracts_end_date')
  @Column({ name: 'end_date', type: 'date' })
  endDate!: string;

  @Column({ name: 'responsible_person', type: 'varchar', length: 200 })
  responsiblePerson!: string;

  @Column({ name: 'responsible_email', type: 'varchar', length: 255, nullable: true })
  responsibleEmail!: string | null;

  @Index('idx_contracts_owner')
  @Column({ name: 'owner_id', type: 'uuid' })
  ownerId!: string;

  @ManyToOne(() => User, (u) => u.contracts, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'owner_id' })
  owner!: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
