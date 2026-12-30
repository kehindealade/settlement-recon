import { EntityManager } from 'typeorm';
import { ReconciliationBreak } from './reconciliation-break.entity';
import { SettlementLine } from '../settlement/settlement-line.entity';
import { ProcessedBatch } from '../worker/processed-batch.entity';

// batches hold this lock shared while they write, so a run is never cleared halfway through one
export function lockRun(manager: EntityManager, runId: string, mode: 'shared' | 'exclusive') {
  const lock = mode === 'shared' ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock';
  return manager.query(`SELECT ${lock}(hashtextextended($1, 0))`, [runId]);
}

// lines left by a failed run would make the next upload look like duplicates
export async function clearRun(manager: EntityManager, runId: string) {
  await manager.delete(SettlementLine, { runId });
  await manager.delete(ReconciliationBreak, { runId });
  await manager.delete(ProcessedBatch, { runId });
}

export const emptyCounts = {
  matchedCount: 0,
  amountMismatchCount: 0,
  missingInLedgerCount: 0,
  missingAtProviderCount: 0,
  duplicateCount: 0,
};
