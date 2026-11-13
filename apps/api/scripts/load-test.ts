import { readFileSync } from 'fs';
import { join } from 'path';
import { Provider } from '../src/settlement/providers';
import { Expected } from './generate-data';

const apiUrl = process.env.API_URL ?? 'http://localhost:3000';
const apiKey = process.env.API_KEY ?? '';
const dataDir = process.argv[2] ?? 'data';

async function call(path: string, init: RequestInit = {}) {
  const response = await fetch(`${apiUrl}${path}`, { ...init, headers: { 'x-api-key': apiKey } });
  if (!response.ok) {
    throw new Error(`${init.method ?? 'GET'} ${path} failed: ${response.status} ${await response.text()}`);
  }
  return response.json();
}

function upload(path: string, file: string, fields: Record<string, string> = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  form.append('file', new Blob([readFileSync(file)], { type: 'text/csv' }), file);
  return call(path, { method: 'POST', body: form });
}

async function waitForRun(runId: string) {
  for (;;) {
    const run = await call(`/runs/${runId}`);
    if (run.status === 'COMPLETED' || run.status === 'FAILED') return run;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

async function main() {
  const expected: Record<Provider, Expected> = JSON.parse(readFileSync(join(dataDir, 'expected.json'), 'utf8'));

  const ledgerStarted = Date.now();
  const ledger = await upload('/ledger/import', join(dataDir, 'ledger.csv'));
  console.log('Ledger import:', ledger, `${Date.now() - ledgerStarted}ms`);

  const started = Date.now();
  const runs = await Promise.all(
    Object.values(Provider).map(async (provider) => {
      const file = join(dataDir, `${provider.toLowerCase()}.csv`);
      const { runId } = await upload('/settlement-files', file, { provider });
      return { provider, run: await waitForRun(runId) };
    }),
  );
  const elapsedMs = Date.now() - started;

  let totalRows = 0;
  let allCorrect = true;
  for (const { provider, run } of runs) {
    totalRows += run.totalRows;
    const got = {
      rows: run.totalRows,
      matched: run.matchedCount,
      amountMismatch: run.amountMismatchCount,
      missingInLedger: run.missingInLedgerCount,
      missingAtProvider: run.missingAtProviderCount,
      duplicate: run.duplicateCount,
    };
    const correct = run.status === 'COMPLETED' &&
      Object.entries(got).every(([key, value]) => expected[provider][key as keyof Expected] === value);
    allCorrect &&= correct;
    console.log(`${provider}: ${run.status} ${correct ? 'MATCHES expected' : 'DIFFERS from expected'}`, got);
  }

  const perSecond = Math.round(totalRows / (elapsedMs / 1000));
  console.log(`Reconciled ${totalRows} rows in ${(elapsedMs / 1000).toFixed(1)}s: ${perSecond} rows/s`);
  if (!allCorrect) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
