import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { ReconciliationRun, RunStatus } from '../run/reconciliation-run.entity';
import { Provider } from '../settlement/providers';

@Injectable()
export class FinalizerService {
  constructor(
    @InjectRepository(ReconciliationRun) private readonly runs: Repository<ReconciliationRun>,
    private readonly dataSource: DataSource,
  ) {}

  async fail(runId: string, reason: string) {
    await this.runs.update(
      {
        id: runId,
        status: In([RunStatus.QUEUED, RunStatus.PARSING, RunStatus.MATCHING, RunStatus.FINALIZING]),
      },
      { status: RunStatus.FAILED, failureReason: reason, finishedAt: new Date() },
    );
  }

  async tryFinalize(runId: string) {
    const [claimed]: [Array<{ provider: Provider }>, number] = await this.dataSource.query(
      `UPDATE reconciliation_runs r
       SET status = 'FINALIZING'
       WHERE r.id = $1
         AND r.status = 'MATCHING'
         AND r."totalBatches" IS NOT NULL
         AND (SELECT count(*) FROM processed_batches b WHERE b."runId" = r.id) >= r."totalBatches"
       RETURNING r.provider`,
      [runId],
    );
    if (!claimed.length) return;

    try {
      await this.dataSource.transaction(async (manager) => {
        const missing: Array<{ id: string }> = await manager.query(
          `WITH run_window AS (
             SELECT date_trunc('day', min("transactionDate")) AS starts,
                    date_trunc('day', max("transactionDate")) + interval '1 day' AS ends
             FROM settlement_lines
             WHERE "runId" = $1
           )
           INSERT INTO reconciliation_breaks ("runId", type, "ledgerReference", "expectedAmount", details)
           SELECT $1, 'MISSING_AT_PROVIDER', l.reference, l.amount,
                  jsonb_build_object('transactionDate', l."transactionDate")
           FROM ledger_entries l, run_window w
           WHERE l.provider = $2
             AND l."transactionDate" >= w.starts
             AND l."transactionDate" < w.ends
             AND NOT EXISTS (SELECT 1 FROM settlement_lines s WHERE s."ledgerEntryId" = l.id)
             AND NOT EXISTS (
               SELECT 1 FROM reconciliation_breaks b
               WHERE b.type = 'MISSING_AT_PROVIDER' AND b."ledgerReference" = l.reference
             )
           RETURNING id`,
          [runId, claimed[0].provider],
        );
        await manager.update(ReconciliationRun, runId, {
          status: RunStatus.COMPLETED,
          missingAtProviderCount: missing.length,
          finishedAt: new Date(),
        });
      });
    } catch (error) {
      await this.runs.update({ id: runId, status: RunStatus.FINALIZING }, { status: RunStatus.MATCHING });
      throw error;
    }
  }
}
