import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { createHash } from 'crypto';
import { SettlementFile } from './settlement-file.entity';
import { UploadSettlementDto } from './dto/upload-settlement.dto';
import { ReconciliationRun, RunStatus } from '../run/reconciliation-run.entity';
import { QueueService } from '../common/queue/queue.service';
import { StorageService } from '../common/storage/storage.service';

@Injectable()
export class SettlementService {
  constructor(
    @InjectRepository(SettlementFile) private readonly files: Repository<SettlementFile>,
    @InjectRepository(ReconciliationRun) private readonly runs: Repository<ReconciliationRun>,
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly queue: QueueService,
  ) {}

  async upload(dto: UploadSettlementDto, file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('File is required');
    const fileHash = createHash('sha256').update(file.buffer).digest('hex');
    const existing = await this.files.findOneBy({ fileHash });
    if (existing) {
      const run = await this.runs.findOneByOrFail({ fileId: existing.id });
      return { runId: run.id, status: run.status, duplicate: true };
    }

    const objectKey = `${dto.provider.toLowerCase()}/${fileHash}.csv`;
    await this.storage.put(objectKey, file.buffer);
    try {
      const run = await this.dataSource.transaction(async (manager) => {
        const saved = await manager.save(SettlementFile, manager.create(SettlementFile, {
          provider: dto.provider, fileHash, objectKey,
          originalName: file.originalname, sizeBytes: file.size,
        }));
        return manager.save(ReconciliationRun, manager.create(ReconciliationRun, {
          fileId: saved.id, provider: dto.provider, status: RunStatus.QUEUED,
        }));
      });
      await this.queue.publish('file.parse', { runId: run.id });
      return { runId: run.id, status: run.status, duplicate: false };
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        const winner = await this.files.findOneByOrFail({ fileHash });
        const run = await this.runs.findOneByOrFail({ fileId: winner.id });
        return { runId: run.id, status: run.status, duplicate: true };
      }
      throw error;
    }
  }
}
