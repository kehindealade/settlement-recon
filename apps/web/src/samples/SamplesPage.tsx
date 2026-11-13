import { SubmitEvent, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query';
import { Expected, generate, SampleFile, SampleSet, Settings } from './generate';
import { BreakType, Provider, Run } from '../runs/types';
import { StatusBadge } from '../runs/StatusBadge';
import { api } from '../api';

const problemLabels: Record<BreakType, string> = {
  AMOUNT_MISMATCH: 'Amount mismatch',
  MISSING_IN_LEDGER: 'Missing in ledger',
  MISSING_AT_PROVIDER: 'Missing at provider',
  DUPLICATE: 'Duplicate',
  INVALID_ROW: 'Invalid row',
};

const rateFields: Array<{ key: keyof Settings['rates']; label: string; hint: string }> = [
  { key: 'amountMismatch', label: 'Amount mismatches', hint: 'fee netted, rounding or wrong amount' },
  { key: 'missingInLedger', label: 'Missing in ledger', hint: 'provider has it, the books don’t' },
  { key: 'missingAtProvider', label: 'Missing at provider', hint: 'books have it, the provider doesn’t' },
  { key: 'duplicate', label: 'Duplicates', hint: 'same line reported twice' },
  { key: 'invalid', label: 'Invalid rows', hint: 'bad amount, date or missing reference' },
];

const checks: Array<{ key: keyof Expected; label: string; actual: (run: Run) => number }> = [
  { key: 'rows', label: 'Rows', actual: (run) => run.totalRows },
  { key: 'matched', label: 'Matched', actual: (run) => run.matchedCount },
  { key: 'amountMismatch', label: 'Mismatch', actual: (run) => run.amountMismatchCount },
  { key: 'missingInLedger', label: 'Not in ledger', actual: (run) => run.missingInLedgerCount },
  { key: 'missingAtProvider', label: 'Not at provider', actual: (run) => run.missingAtProviderCount },
  { key: 'duplicate', label: 'Duplicate', actual: (run) => run.duplicateCount },
  { key: 'invalid', label: 'Invalid', actual: (run) => run.invalidCount },
];

function download(file: SampleFile) {
  const url = URL.createObjectURL(new Blob([file.csv], { type: 'text/csv' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  URL.revokeObjectURL(url);
}

export function SamplesPage() {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(new Date(Date.now() - 86400000).toISOString().slice(0, 10));
  const [count, setCount] = useState('500');
  const [providers, setProviders] = useState<Provider[]>(['PAYSTACK', 'FLUTTERWAVE', 'VFD']);
  const [seed, setSeed] = useState(String(Math.floor(Math.random() * 1_000_000)));
  const [rates, setRates] = useState<Settings['rates']>({
    amountMismatch: 2, missingInLedger: 1, missingAtProvider: 1, duplicate: 0.5, invalid: 0.4,
  });
  const [sample, setSample] = useState<SampleSet | null>(null);
  const [tab, setTab] = useState('ledger');
  const [onlyProblems, setOnlyProblems] = useState(false);

  const send = useMutation({
    mutationFn: async (set: SampleSet) => {
      const ledgerForm = new FormData();
      ledgerForm.append('file', new File([set.ledger.csv], set.ledger.name, { type: 'text/csv' }));
      const ledger = await api.post<{ received: number; inserted: number; skipped: number }>('/ledger/import', ledgerForm);

      const runs: Array<{ provider: Provider; runId: string; duplicate: boolean; expected: Expected }> = [];
      for (const { provider, file, expected } of set.files) {
        const form = new FormData();
        form.append('provider', provider);
        form.append('file', new File([file.csv], file.name, { type: 'text/csv' }));
        const result = await api.post<{ runId: string; duplicate: boolean }>('/settlement-files', form);
        runs.push({ provider, ...result, expected });
      }
      return { ledger, runs };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['runs'] }),
  });

  const runs = useQueries({
    queries: (send.data?.runs ?? []).map((item) => ({
      queryKey: ['runs', item.runId],
      queryFn: () => api.get<Run>(`/runs/${item.runId}`),
      refetchInterval: (query: { state: { data?: Run } }) => {
        const status = query.state.data?.status;
        return status === 'COMPLETED' || status === 'FAILED' ? false : 1000;
      },
    })),
  });

  function toggleProvider(provider: Provider) {
    setProviders(providers.includes(provider)
      ? providers.filter((item) => item !== provider)
      : [...providers, provider]);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const set = generate({ date, count: Number(count), providers, seed: Number(seed), rates });
    setSample(set);
    setTab('ledger');
    send.reset();
  }

  const finished = send.isSuccess && runs.every((run) => run.data?.status === 'COMPLETED' || run.data?.status === 'FAILED');
  const allMatch = finished && send.data!.runs.every((item, index) => {
    const run = runs[index].data;
    return run?.status === 'COMPLETED' && checks.every((check) => check.actual(run) === item.expected[check.key]);
  });

  const preview = tab === 'ledger' ? sample?.ledger : sample?.files.find((item) => item.provider === tab)?.file;
  const previewRows = (preview?.rows ?? []).filter((row) => !onlyProblems || row.problem);

  return (
    <>
      <h1 className="text-2xl font-semibold">Sample data</h1>
      <p className="mt-1 text-sm text-slate-500">
        Generate a ledger and provider settlement files with known problems planted in them, then send them through
        the API and check every count comes back as expected.
      </p>

      <form onSubmit={submit} className="mt-6 grid gap-6 rounded-xl border border-slate-200 bg-white p-6 lg:grid-cols-3">
        <div className="space-y-4">
          <div>
            <label htmlFor="date" className="block text-sm font-medium">Settlement date</label>
            <input
              id="date" type="date" required value={date} onChange={(e) => setDate(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
            <p className="mt-1 text-xs text-slate-500">
              Use a date with no other ledger entries, or older entries also show up as missing at provider
            </p>
          </div>
          <div>
            <label htmlFor="count" className="block text-sm font-medium">Transactions per provider</label>
            <input
              id="count" type="number" min="10" max="20000" step="1" required value={count}
              onChange={(e) => setCount(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label htmlFor="seed" className="block text-sm font-medium">Seed</label>
            <div className="mt-1 flex gap-2">
              <input
                id="seed" type="number" min="0" required value={seed} onChange={(e) => setSeed(e.target.value)}
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
              <button
                type="button" onClick={() => setSeed(String(Math.floor(Math.random() * 1_000_000)))}
                className="shrink-0 rounded-md border border-slate-300 px-3 text-sm hover:bg-slate-50"
              >
                New
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">The same seed and settings give the same files</p>
          </div>
        </div>

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">Problems to plant, % of transactions</legend>
          {rateFields.map((field) => (
            <div key={field.key} className="flex items-center gap-3">
              <div className="flex-1">
                <label htmlFor={field.key} className="block text-sm">{field.label}</label>
                <span className="text-xs text-slate-500">{field.hint}</span>
              </div>
              <input
                id={field.key} type="number" min="0" max="20" step="0.1" required value={rates[field.key]}
                onChange={(e) => setRates({ ...rates, [field.key]: Number(e.target.value) })}
                className="w-20 rounded-md border border-slate-300 px-2 py-1.5 text-right text-sm tabular-nums outline-none focus:border-indigo-500"
              />
              <span className="w-16 text-right text-xs tabular-nums text-slate-500">
                ≈ {Math.round((Number(count) * rates[field.key]) / 100)} rows
              </span>
            </div>
          ))}
        </fieldset>

        <div className="flex flex-col justify-between gap-4">
          <fieldset>
            <legend className="text-sm font-medium">Providers</legend>
            <div className="mt-2 space-y-2">
              {(['PAYSTACK', 'FLUTTERWAVE', 'VFD'] as const).map((provider) => (
                <label key={provider} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox" checked={providers.includes(provider)} onChange={() => toggleProvider(provider)}
                    className="size-4 accent-indigo-600"
                  />
                  {provider.charAt(0) + provider.slice(1).toLowerCase()}
                </label>
              ))}
            </div>
          </fieldset>
          <button
            type="submit" disabled={!providers.length}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
          >
            Generate
          </button>
        </div>
      </form>

      {sample && (
        <>
          <section className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Generated files</h2>
              <button
                onClick={() => send.mutate(sample)} disabled={send.isPending || send.isSuccess}
                className="rounded-md bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:opacity-60"
              >
                {send.isPending ? 'Sending…' : send.isSuccess ? 'Sent' : 'Send to API'}
              </button>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[{ label: 'Ledger', file: sample.ledger, expected: null }, ...sample.files.map((item) => ({
                label: item.provider.charAt(0) + item.provider.slice(1).toLowerCase(), file: item.file, expected: item.expected,
              }))].map(({ label, file, expected }) => (
                <div key={file.name} className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-medium">{label}</p>
                      <p className="text-xs text-slate-500">
                        {file.rows.length.toLocaleString()} rows · {(file.csv.length / 1024).toFixed(1)} KB
                      </p>
                    </div>
                    <button
                      onClick={() => download(file)} aria-label={`Download ${file.name}`}
                      className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-50"
                    >
                      Download
                    </button>
                  </div>
                  {expected && (
                    <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                      {checks.slice(1).map((check) => (
                        <div key={check.key} className="flex justify-between">
                          <dt className="text-slate-500">{check.label}</dt>
                          <dd className="tabular-nums">{expected[check.key]}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </div>
              ))}
            </div>
          </section>

          {send.isError && (
            <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              {send.error.message}
            </p>
          )}

          {send.isSuccess && (
            <section className="mt-8">
              <h2 className="text-lg font-semibold">Expected vs actual</h2>
              <p className="mt-1 text-sm text-slate-500">
                Ledger: {send.data.ledger.inserted.toLocaleString()} inserted,{' '}
                {send.data.ledger.skipped.toLocaleString()} already there
              </p>
              {finished && (
                <p
                  role="status"
                  className={`mt-3 rounded-lg border px-4 py-3 text-sm font-medium ${
                    allMatch ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  {allMatch
                    ? 'All counts match what was planted'
                    : 'Some counts differ. Earlier ledger entries for the same date also count as missing at provider'}
                </p>
              )}
              <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">Run</th>
                      <th className="px-4 py-3 font-medium">Status</th>
                      {checks.map((check) => (
                        <th key={check.key} className="px-3 py-3 text-right font-medium">{check.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {send.data.runs.map((item, index) => {
                      const run = runs[index].data;
                      return (
                        <tr key={item.runId}>
                          <td className="px-4 py-3">
                            <Link to={`/runs/${item.runId}`} className="font-medium text-indigo-600 hover:underline">
                              {item.provider.charAt(0) + item.provider.slice(1).toLowerCase()}
                            </Link>
                            {item.duplicate && <span className="ml-2 text-xs text-slate-500">already uploaded</span>}
                          </td>
                          <td className="px-4 py-3">{run ? <StatusBadge status={run.status} /> : '…'}</td>
                          {checks.map((check) => {
                            const actual = run ? check.actual(run) : null;
                            const done = run?.status === 'COMPLETED';
                            const ok = actual === item.expected[check.key];
                            return (
                              <td
                                key={check.key}
                                className={`px-3 py-3 text-right tabular-nums ${done ? (ok ? 'text-emerald-700' : 'font-semibold text-rose-700') : 'text-slate-400'}`}
                                title={`Expected ${item.expected[check.key]}`}
                              >
                                {actual ?? '–'}
                                {done && <span className="ml-1">{ok ? '✓' : `≠ ${item.expected[check.key]}`}</span>}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div role="tablist" className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5 text-sm">
                {['ledger', ...sample.files.map((item) => item.provider)].map((value) => (
                  <button
                    key={value} role="tab" aria-selected={tab === value} onClick={() => setTab(value)}
                    className={`rounded-md px-3 py-1 ${tab === value ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}
                  >
                    {value.charAt(0).toUpperCase() + value.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox" checked={onlyProblems} onChange={(e) => setOnlyProblems(e.target.checked)}
                  className="size-4 accent-indigo-600"
                />
                Only rows with planted problems
              </label>
            </div>

            {preview && (
              <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">Planted</th>
                      {preview.headers.map((header) => (
                        <th key={header} className="whitespace-nowrap px-3 py-2 font-mono font-medium">{header}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {previewRows.slice(0, 50).map((row, index) => (
                      <tr key={index} className={row.problem ? 'bg-amber-50/60' : ''}>
                        <td className="whitespace-nowrap px-3 py-1.5">
                          {row.problem && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                              {problemLabels[row.problem]}
                            </span>
                          )}
                        </td>
                        {row.cells.map((cell, cellIndex) => (
                          <td key={cellIndex} className="whitespace-nowrap px-3 py-1.5 font-mono">
                            {cell || <span className="text-rose-500">empty</span>}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
                  Showing {Math.min(50, previewRows.length).toLocaleString()} of {previewRows.length.toLocaleString()} rows.
                  The Planted column is not part of the file.
                </p>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
