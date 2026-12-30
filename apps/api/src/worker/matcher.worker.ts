import { Injectable, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { FinalizerService } from './finalizer.service';
import { ProcessedBatch } from './processed-batch.entity';
import { BreakType, ReconciliationBreak } from '../run/reconciliation-break.entity';
import { ReconciliationRun, RunStatus } from '../run/reconciliation-run.entity';
import { lockRun } from '../run/clear-run';
import { MatchStatus } from '../settlement/settlement-line.entity';
import { nairaToKobo, Provider, SettlementRow } from '../settlement/providers';
import { LedgerEntry } from '../ledger/ledger-entry.entity';
import { QueueService } from '../common/queue/queue.service';
import { RedisService } from '../common/redis/redis.service';

interface MatchMessage {
  runId: string;
  batchId: string;
  provider: Provider;
  rows: SettlementRow[];
}

@Injectable()
export class MatcherWorker implements OnApplicationBootstrap {
  constructor(
    private readonly dataSource: DataSource,
    private readonly finalizer: FinalizerService,
    private readonly queue: QueueService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (this.config.get<string>('RUN_WORKER') !== 'true') return;
    await this.queue.consume<MatchMessage>(
      'rows.match',
      (message) => this.match(message),
      (message, reason) => this.finalizer.fail(message.runId, `Batch ${message.batchId} failed: ${reason}`),
    );
  }

  async match(message: MatchMessage) {
    const processed = await this.dataSource.transaction(async (manager) => {
      await lockRun(manager, message.runId, 'shared');
      const run = await manager.findOneBy(ReconciliationRun, { id: message.runId });
      if (!run || run.status === RunStatus.FAILED) return false;

      const claimed = await manager
        .createQueryBuilder()
        .insert()
        .into(ProcessedBatch)
        .values({ batchId: message.batchId, runId: message.runId })
        .orIgnore()
        .returning(['batchId'])
        .execute();
      if (!claimed.raw.length) return false;

      const references = [...new Set(message.rows.map((row) => row.providerReference))];
      const entries: Array<Pick<LedgerEntry, 'id' | 'reference' | 'amount' | 'currency'>> = await manager.query(
        `SELECT id, reference, amount, currency
         FROM ledger_entries
         WHERE provider = $1 AND reference = ANY($2::varchar[])`,
        [message.provider, references],
      );
      const ledger = new Map(entries.map((entry) => [entry.reference, entry]));

      const lines = message.rows.map((row) => {
        const entry = ledger.get(row.providerReference) ?? null;
        if (!entry) return { ...row, entry, status: MatchStatus.MISSING_IN_LEDGER };
        const sameAmount = nairaToKobo(entry.amount) === nairaToKobo(row.amount);
        const status = sameAmount && entry.currency === row.currency
          ? MatchStatus.MATCHED
          : MatchStatus.AMOUNT_MISMATCH;
        return { ...row, entry, status };
      });
      // same insert order in every batch, so workers racing on duplicate references can't deadlock
      lines.sort((a, b) => a.providerReference.localeCompare(b.providerReference));

      const inserted: Array<{ providerReference: string }> = await manager.query(
        `INSERT INTO settlement_lines
           ("runId", provider, "providerReference", amount, fee, currency,
            "transactionDate", raw, "matchStatus", "ledgerEntryId")
         SELECT $1, $2::provider, l.reference, l.amount, l.fee, l.currency,
                l.transaction_date, l.raw::jsonb, l.status::match_status, l.ledger_entry_id
         FROM unnest($3::varchar[], $4::numeric[], $5::numeric[], $6::varchar[],
                     $7::timestamptz[], $8::text[], $9::text[], $10::uuid[])
           AS l(reference, amount, fee, currency, transaction_date, raw, status, ledger_entry_id)
         ON CONFLICT (provider, "providerReference") DO NOTHING
         RETURNING "providerReference"`,
        [
          message.runId,
          message.provider,
          lines.map((line) => line.providerReference),
          lines.map((line) => line.amount),
          lines.map((line) => line.fee),
          lines.map((line) => line.currency),
          lines.map((line) => line.transactionDate),
          lines.map((line) => JSON.stringify(line.raw)),
          lines.map((line) => line.status),
          lines.map((line) => line.entry?.id ?? null),
        ],
      );

      const available = new Map<string, number>();
      for (const row of inserted) {
        available.set(row.providerReference, (available.get(row.providerReference) ?? 0) + 1);
      }
      const kept: typeof lines = [];
      const duplicates: typeof lines = [];
      for (const line of lines) {
        const remaining = available.get(line.providerReference) ?? 0;
        if (remaining > 0) {
          available.set(line.providerReference, remaining - 1);
          kept.push(line);
        } else {
          duplicates.push(line);
        }
      }

      const breaks = [
        ...kept
          .filter((line) => line.status !== MatchStatus.MATCHED)
          .map((line) => ({
            runId: message.runId,
            type: line.status === MatchStatus.AMOUNT_MISMATCH
              ? BreakType.AMOUNT_MISMATCH
              : BreakType.MISSING_IN_LEDGER,
            providerReference: line.providerReference,
            ledgerReference: line.entry?.reference ?? null,
            expectedAmount: line.entry?.amount ?? null,
            actualAmount: line.amount,
            details: { currency: line.currency, transactionDate: line.transactionDate },
          })),
        ...duplicates.map((line) => ({
          runId: message.runId,
          type: BreakType.DUPLICATE,
          providerReference: line.providerReference,
          ledgerReference: line.entry?.reference ?? null,
          expectedAmount: line.entry?.amount ?? null,
          actualAmount: line.amount,
          details: { raw: line.raw },
        })),
      ];
      if (breaks.length) await manager.insert(ReconciliationBreak, breaks);

      const count = (status: MatchStatus) => kept.filter((line) => line.status === status).length;
      await manager.query(
        `UPDATE reconciliation_runs
         SET "matchedCount" = "matchedCount" + $2,
             "amountMismatchCount" = "amountMismatchCount" + $3,
             "missingInLedgerCount" = "missingInLedgerCount" + $4,
             "duplicateCount" = "duplicateCount" + $5
         WHERE id = $1`,
        [
          message.runId,
          count(MatchStatus.MATCHED),
          count(MatchStatus.AMOUNT_MISMATCH),
          count(MatchStatus.MISSING_IN_LEDGER),
          duplicates.length,
        ],
      );
      return true;
    });

    if (processed) await this.redis.increment(`run:${message.runId}:batches`, 86400);
    await this.finalizer.tryFinalize(message.runId);
  }
}
