import { Entity, PrimaryColumn, Column, Index, CreateDateColumn } from 'typeorm';

@Entity('processed_batches')
export class ProcessedBatch {
  @PrimaryColumn({ length: 80 })
  batchId!: string;

  @Index()
  @Column('uuid')
  runId!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  processedAt!: Date;
}
