import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';
import { Provider } from './providers';

export enum MatchStatus {
  MATCHED = 'MATCHED',
  AMOUNT_MISMATCH = 'AMOUNT_MISMATCH',
  MISSING_IN_LEDGER = 'MISSING_IN_LEDGER',
}

@Entity('settlement_lines')
@Index(['provider', 'providerReference'], { unique: true })
export class SettlementLine {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index()
  @Column('uuid')
  runId!: string;

  @Column({ type: 'enum', enum: Provider, enumName: 'provider' })
  provider!: Provider;

  @Column({ length: 100 })
  providerReference!: string;

  @Column('numeric', { precision: 14, scale: 2 })
  amount!: string;

  @Column('numeric', { precision: 14, scale: 2, default: 0 })
  fee!: string;

  @Column({ length: 3 })
  currency!: string;

  @Column({ type: 'timestamptz' })
  transactionDate!: Date;

  @Column('jsonb')
  raw!: Record<string, string>;

  @Column({ type: 'enum', enum: MatchStatus, enumName: 'match_status' })
  matchStatus!: MatchStatus;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  ledgerEntryId!: string | null;
}
