import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { createHash } from 'crypto';
import { SettlementFile } from './settlement-file.entity';
import { UploadSettlementDto } from './dto/upload-settlement.dto';
import { ReconciliationRun, RunStatus } from '../run/reconciliation-run.entity';
import { QueueService } from '../common/queue/queue.service';
import { StorageService } from '../common/storage/storage.service';
import { RedisService } from '../common/redis/redis.service';
import { clearRun, emptyCounts, lockRun } from '../run/clear-run';

@Injectable()
export class SettlementService {
  constructor(
    @InjectRepository(SettlementFile) private readonly files: Repository<SettlementFile>,
    @InjectRepository(ReconciliationRun) private readonly runs: Repository<ReconciliationRun>,
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly queue: QueueService,
    private readonly redis: RedisService,
  ) {}

  async upload(dto: UploadSettlementDto, file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('File is required');
    const fileHash = createHash('sha256').update(file.buffer).digest('hex');
    const objectKey = `${dto.provider.toLowerCase()}/${fileHash}.csv`;
    const existing = await this.files.findOneBy({ provider: dto.provider, fileHash });
    if (existing) {
      const run = await this.runs.findOneByOrFail({ fileId: existing.id });
      const stuck = run.status === RunStatus.QUEUED && Date.now() - run.createdAt.getTime() > 60000;
      if (run.status !== RunStatus.FAILED && !stuck) return { runId: run.id, status: run.status, duplicate: true };

      await this.storage.put(existing.objectKey, file.buffer);
      return { runId: run.id, status: RunStatus.QUEUED, duplicate: !(await this.restart(run)) };
    }

    await this.storage.put(objectKey, file.buffer);
    try {
      const run = await this.dataSource.transaction(async (manager) => {
        const saved = await manager.save(SettlementFile, manager.create(SettlementFile, {
          provider: dto.provider, fileHash, objectKey,
          originalName: file.originalname.slice(0, 255), sizeBytes: file.size,
        }));
        return manager.save(ReconciliationRun, manager.create(ReconciliationRun, {
          fileId: saved.id, provider: dto.provider, status: RunStatus.QUEUED,
        }));
      });
      await this.enqueue(run.id);
      return { runId: run.id, status: run.status, duplicate: false };
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        const winner = await this.files.findOneByOrFail({ provider: dto.provider, fileHash });
        const run = await this.runs.findOneByOrFail({ fileId: winner.id });
        return { runId: run.id, status: run.status, duplicate: true };
      }
      throw error;
    }
  }

  private async restart(run: ReconciliationRun) {
    const restarted = await this.dataSource.transaction(async (manager) => {
      await lockRun(manager, run.id, 'exclusive');
      const reset = await manager.update(ReconciliationRun, { id: run.id, status: run.status }, {
        ...emptyCounts, status: RunStatus.QUEUED, totalRows: 0, totalBatches: null, invalidCount: 0,
        failureReason: null, startedAt: null, parsedAt: null, finishedAt: null,
      });
      if (reset.affected) await clearRun(manager, run.id);
      return !!reset.affected;
    });
    if (!restarted) return false;
    await this.redis.remove(`run:${run.id}:batches`);
    await this.enqueue(run.id);
    return true;
  }

  private async enqueue(runId: string) {
    try {
      await this.queue.publish('file.parse', { runId });
    } catch (error) {
      await this.runs.update({ id: runId, status: RunStatus.QUEUED }, {
        status: RunStatus.FAILED, failureReason: 'Could not be queued, upload the file again', finishedAt: new Date(),
      });
      throw error;
    }
  }
}
