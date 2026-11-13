import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Not, Repository } from 'typeorm';
import { ReconciliationRun } from './reconciliation-run.entity';
import { ReconciliationBreak } from './reconciliation-break.entity';
import { ListRunsDto } from './dto/list-runs.dto';
import { ListBreaksDto } from './dto/list-breaks.dto';
import { ResolveBreakDto } from './dto/resolve-break.dto';
import { RedisService } from '../common/redis/redis.service';

@Injectable()
export class RunService {
  constructor(
    @InjectRepository(ReconciliationRun) private readonly runs: Repository<ReconciliationRun>,
    @InjectRepository(ReconciliationBreak) private readonly breaks: Repository<ReconciliationBreak>,
    private readonly dataSource: DataSource,
    private readonly redis: RedisService,
  ) {}

  findAll(dto: ListRunsDto) {
    return this.runs.find({ order: { createdAt: 'DESC' }, take: dto.limit, skip: dto.offset });
  }

  async findOne(id: string) {
    const run = await this.runs.findOneBy({ id });
    if (!run) throw new NotFoundException('Run not found');

    const processedBatches = await this.redis.getNumber(`run:${id}:batches`);
    const durationMs = run.startedAt && run.finishedAt
      ? run.finishedAt.getTime() - run.startedAt.getTime()
      : null;
    return { ...run, processedBatches, durationMs };
  }

  async findBreaks(id: string, dto: ListBreaksDto) {
    await this.findOne(id);
    const resolved = dto.state === 'resolved' ? Not(IsNull()) : IsNull();
    const [items, total] = await this.breaks.findAndCount({
      where: {
        runId: id,
        ...(dto.type ? { type: dto.type } : {}),
        ...(dto.state ? { resolvedAt: resolved } : {}),
      },
      order: { createdAt: 'ASC' },
      take: dto.limit,
      skip: dto.offset,
    });
    return { total, items };
  }

  async resolve(id: string, dto: ResolveBreakDto) {
    return this.dataSource.transaction(async (manager) => {
      const item = await manager.findOne(ReconciliationBreak, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!item) throw new NotFoundException('Break not found');
      if (item.resolvedAt) throw new BadRequestException('Break is already resolved');

      item.resolvedAt = new Date();
      item.resolutionNote = dto.note;
      return manager.save(ReconciliationBreak, item);
    });
  }
}
