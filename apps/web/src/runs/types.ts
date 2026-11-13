export type Provider = 'PAYSTACK' | 'FLUTTERWAVE' | 'VFD';

export type RunStatus = 'QUEUED' | 'PARSING' | 'MATCHING' | 'FINALIZING' | 'COMPLETED' | 'FAILED';

export type BreakType =
  | 'AMOUNT_MISMATCH'
  | 'MISSING_IN_LEDGER'
  | 'MISSING_AT_PROVIDER'
  | 'DUPLICATE'
  | 'INVALID_ROW';

export interface Run {
  id: string;
  fileId: string;
  provider: Provider;
  status: RunStatus;
  totalRows: number;
  totalBatches: number | null;
  matchedCount: number;
  amountMismatchCount: number;
  missingInLedgerCount: number;
  missingAtProviderCount: number;
  duplicateCount: number;
  invalidCount: number;
  failureReason: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  processedBatches?: number;
  durationMs?: number | null;
}

export interface ReconciliationBreak {
  id: string;
  runId: string;
  type: BreakType;
  providerReference: string | null;
  ledgerReference: string | null;
  expectedAmount: string | null;
  actualAmount: string | null;
  details: { row?: number; error?: string; transactionDate?: string };
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
}
