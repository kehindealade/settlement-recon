import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { parse } from 'csv-parse';
import { FinalizerService } from './finalizer.service';
import { ReconciliationRun, RunStatus } from '../run/reconciliation-run.entity';
import { BreakType, ReconciliationBreak } from '../run/reconciliation-break.entity';
import { SettlementFile } from '../settlement/settlement-file.entity';
import { adapters, SettlementRow } from '../settlement/providers';
import { QueueService } from '../common/queue/queue.service';
import { StorageService } from '../common/storage/storage.service';

// postgres can't store a nul character
const withoutNul = (value: string) => value.replaceAll('\0', '');
const cleanRow = (row: Record<string, string>) => Object.fromEntries(
  Object.entries(row).map(([key, value]) => [withoutNul(key), withoutNul(value)]),
);

@Injectable()
export class ParserWorker implements OnApplicationBootstrap {
  constructor(
    @InjectRepository(ReconciliationRun) private readonly runs: Repository<ReconciliationRun>,
    @InjectRepository(SettlementFile) private readonly files: Repository<SettlementFile>,
    @InjectRepository(ReconciliationBreak) private readonly breaks: Repository<ReconciliationBreak>,
    private readonly dataSource: DataSource,
    private readonly finalizer: FinalizerService,
    private readonly storage: StorageService,
    private readonly queue: QueueService,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get<string>('RUN_WORKER') !== 'true') return;
    await this.queue.consume<{ runId: string }>(
      'file.parse',
      ({ runId }) => this.parse(runId),
      ({ runId }, reason) => this.finalizer.fail(runId, `Parsing failed: ${reason}`),
    );
  }

  async parse(runId: string) {
    const run = await this.runs.findOneBy({ id: runId });
    if (!run) return;
    if (run.status === RunStatus.MATCHING) return this.finalizer.tryFinalize(run.id);
    if (run.status !== RunStatus.QUEUED && run.status !== RunStatus.PARSING) return;

    const file = await this.files.findOneByOrFail({ id: run.fileId });
    await this.runs.update(run.id, { status: RunStatus.PARSING, startedAt: run.startedAt ?? new Date() });

    const batchSize = Number(this.config.get<string>('BATCH_SIZE', '1000'));
    const parser = (await this.storage.get(file.objectKey)).pipe(
      parse({ columns: true, trim: true, skip_empty_lines: true, bom: true }),
    );
    const invalid: ReconciliationBreak[] = [];
    let rows: SettlementRow[] = [];
    let batches = 0;
    let totalRows = 0;

    for await (const record of parser as AsyncIterable<Record<string, string>>) {
      totalRows++;
      try {
        rows.push(adapters[run.provider](record));
      } catch (error) {
        invalid.push(this.breaks.create({
          runId, type: BreakType.INVALID_ROW,
          details: { row: totalRows, error: withoutNul((error as Error).message), raw: cleanRow(record) },
        }));
      }
      if (rows.length === batchSize) {
        await this.queue.send('rows.match', {
          runId, batchId: `${runId}:${batches++}`, provider: run.provider, rows,
        });
        rows = [];
      }
    }
    if (rows.length) {
      await this.queue.send('rows.match', {
        runId, batchId: `${runId}:${batches++}`, provider: run.provider, rows,
      });
    }
    await this.queue.flush();

    await this.dataSource.transaction(async (manager) => {
      const parsed = await manager.update(ReconciliationRun, { id: run.id, status: RunStatus.PARSING }, {
        status: RunStatus.MATCHING,
        totalRows,
        totalBatches: batches,
        invalidCount: invalid.length,
        parsedAt: new Date(),
      });
      if (parsed.affected) await manager.save(ReconciliationBreak, invalid, { chunk: 1000 });
    });
    await this.finalizer.tryFinalize(run.id);
  }
}
