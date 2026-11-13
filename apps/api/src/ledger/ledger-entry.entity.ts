import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn } from 'typeorm';
import { Provider } from '../settlement/providers';

@Entity('ledger_entries')
@Index(['provider', 'transactionDate'])
export class LedgerEntry {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ length: 100, unique: true })
  reference!: string;

  @Column({ type: 'enum', enum: Provider, enumName: 'provider' })
  provider!: Provider;

  @Column('numeric', { precision: 14, scale: 2 })
  amount!: string;

  @Column({ length: 3, default: 'NGN' })
  currency!: string;

  @Column({ type: 'timestamptz' })
  transactionDate!: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
