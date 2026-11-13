import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn } from 'typeorm';

export enum BreakType {
  AMOUNT_MISMATCH = 'AMOUNT_MISMATCH',
  MISSING_IN_LEDGER = 'MISSING_IN_LEDGER',
  MISSING_AT_PROVIDER = 'MISSING_AT_PROVIDER',
  DUPLICATE = 'DUPLICATE',
  INVALID_ROW = 'INVALID_ROW',
}

@Entity('reconciliation_breaks')
@Index(['runId', 'type'])
export class ReconciliationBreak {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  runId!: string;

  @Column({ type: 'enum', enum: BreakType, enumName: 'break_type' })
  type!: BreakType;

  @Column({ type: 'varchar', length: 100, nullable: true })
  providerReference!: string | null;

  @Index()
  @Column({ type: 'varchar', length: 100, nullable: true })
  ledgerReference!: string | null;

  @Column('numeric', { precision: 14, scale: 2, nullable: true })
  expectedAmount!: string | null;

  @Column('numeric', { precision: 14, scale: 2, nullable: true })
  actualAmount!: string | null;

  @Column({ type: 'jsonb', default: () => "'{}'::jsonb" })
  details!: Record<string, unknown>;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;

  @Column({ type: 'text', nullable: true })
  resolutionNote!: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
