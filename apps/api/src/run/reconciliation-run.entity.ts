import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn } from 'typeorm';
import { Provider } from '../settlement/providers';

export enum RunStatus {
  QUEUED = 'QUEUED',
  PARSING = 'PARSING',
  MATCHING = 'MATCHING',
  FINALIZING = 'FINALIZING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

@Entity('reconciliation_runs')
export class ReconciliationRun {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column('uuid')
  fileId!: string;

  @Column({ type: 'enum', enum: Provider, enumName: 'provider' })
  provider!: Provider;

  @Column({ type: 'enum', enum: RunStatus, enumName: 'run_status', default: RunStatus.QUEUED })
  status!: RunStatus;

  @Column('int', { default: 0 })
  totalRows!: number;

  @Column({ type: 'int', nullable: true })
  totalBatches!: number | null;

  @Column('int', { default: 0 })
  matchedCount!: number;

  @Column('int', { default: 0 })
  amountMismatchCount!: number;

  @Column('int', { default: 0 })
  missingInLedgerCount!: number;

  @Column('int', { default: 0 })
  missingAtProviderCount!: number;

  @Column('int', { default: 0 })
  duplicateCount!: number;

  @Column('int', { default: 0 })
  invalidCount!: number;

  @Column({ type: 'text', nullable: true })
  failureReason!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  parsedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
