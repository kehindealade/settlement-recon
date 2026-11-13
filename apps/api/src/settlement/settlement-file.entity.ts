import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';
import { Provider } from './providers';

@Entity('settlement_files')
export class SettlementFile {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'enum', enum: Provider, enumName: 'provider' })
  provider!: Provider;

  @Column({ length: 64, unique: true })
  fileHash!: string;

  @Column({ length: 255 })
  objectKey!: string;

  @Column({ length: 255 })
  originalName!: string;

  @Column('int')
  sizeBytes!: number;

  @CreateDateColumn({ type: 'timestamptz' })
  uploadedAt!: Date;
}
