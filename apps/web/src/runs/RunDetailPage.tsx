import { SubmitEvent, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import {
  keepPreviousData, useMutation, useQuery, useQueryClient,
} from '@tanstack/react-query';
import { BreakType, ReconciliationBreak, Run } from './types';
import { StatusBadge } from './StatusBadge';
import { api, ApiError } from '../api';
import { formatMinor, formatMoney, toMinor } from '../money';

const breakTypes: Array<{ type: BreakType; label: string; count: (run: Run) => number }> = [
  { type: 'AMOUNT_MISMATCH', label: 'Amount mismatch', count: (run) => run.amountMismatchCount },
  { type: 'MISSING_IN_LEDGER', label: 'Missing in ledger', count: (run) => run.missingInLedgerCount },
  { type: 'MISSING_AT_PROVIDER', label: 'Missing at provider', count: (run) => run.missingAtProviderCount },
  { type: 'DUPLICATE', label: 'Duplicate', count: (run) => run.duplicateCount },
  { type: 'INVALID_ROW', label: 'Invalid row', count: (run) => run.invalidCount },
];

export function RunDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [type, setType] = useState<BreakType | ''>('');
  const [state, setState] = useState<'open' | 'resolved' | ''>('open');
  const [offset, setOffset] = useState(0);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [note, setNote] = useState('');

  const run = useQuery({
    queryKey: ['runs', id],
    queryFn: () => api.get<Run>(`/runs/${id}`),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'COMPLETED' || status === 'FAILED' ? false : 1000;
    },
  });
  const running = run.data?.status !== 'COMPLETED' && run.data?.status !== 'FAILED';

  const params = new URLSearchParams({ limit: '20', offset: String(offset) });
  if (type) params.set('type', type);
  if (state) params.set('state', state);
  const breaks = useQuery({
    queryKey: ['runs', id, 'breaks', run.data?.status, type, state, offset],
    queryFn: () => api.get<{ total: number; items: ReconciliationBreak[] }>(`/runs/${id}/breaks?${params}`),
    enabled: run.isSuccess,
    placeholderData: keepPreviousData,
    refetchInterval: running ? 2000 : false,
  });

  const resolve = useMutation({
    mutationFn: (breakId: string) => api.post<ReconciliationBreak>(`/breaks/${breakId}/resolve`, { note }),
    onSuccess: () => {
      setResolvingId(null);
      setNote('');
      queryClient.invalidateQueries({ queryKey: ['runs', id, 'breaks'] });
    },
  });

  function filter(nextType: BreakType | '', nextState = state) {
    setType(nextType);
    setState(nextState);
    setOffset(0);
    setResolvingId(null);
  }

  function submitResolve(event: SubmitEvent, breakId: string) {
    event.preventDefault();
    resolve.mutate(breakId);
  }

  if (run.isPending) return <p className="text-slate-500">Loading run…</p>;
  if (run.error instanceof ApiError && [400, 404].includes(run.error.status)) {
    return (
      <div className="py-16 text-center">
        <h1 className="text-lg font-semibold">Run not found</h1>
        <Link to="/runs" className="mt-2 inline-block text-sm text-indigo-600 hover:underline">Back to runs</Link>
      </div>
    );
  }
  if (run.isError) {
    return (
      <p role="alert" className="text-rose-600">
        {run.error.message}{' '}
        <button onClick={() => run.refetch()} className="underline">Try again</button>
      </p>
    );
  }

  const data = run.data;
  const totalBreaks = breakTypes.reduce((sum, item) => sum + item.count(data), 0);
  const matchRate = data.totalRows ? (data.matchedCount / data.totalRows) * 100 : 0;
  const progress = data.totalBatches ? Math.min(100, ((data.processedBatches ?? 0) / data.totalBatches) * 100) : 0;

  return (
    <>
      <Link to="/runs" className="text-sm text-slate-500 hover:text-slate-900">← All runs</Link>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">
          {data.provider.charAt(0) + data.provider.slice(1).toLowerCase()} settlement
        </h1>
        <StatusBadge status={data.status} />
      </div>
      <p className="mt-1 text-sm text-slate-500">
        Uploaded {new Date(data.createdAt).toLocaleString()}
        {data.durationMs != null && ` · reconciled in ${(data.durationMs / 1000).toFixed(1)}s`}
      </p>

      {(location.state as { duplicate?: boolean } | null)?.duplicate && (
        <p className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          This file was already uploaded, so you are looking at its original run
        </p>
      )}
      {data.status === 'FAILED' && (
        <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {data.failureReason ?? 'The run failed'}
        </p>
      )}

      {running && (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex justify-between text-sm">
            <span className="font-medium">
              {data.status === 'QUEUED' && 'Waiting for a worker…'}
              {data.status === 'PARSING' && 'Reading the file…'}
              {data.status === 'MATCHING' && `Matching batch ${data.processedBatches ?? 0} of ${data.totalBatches}`}
              {data.status === 'FINALIZING' && 'Looking for ledger entries missing at the provider…'}
            </span>
            <span className="tabular-nums text-slate-500">{data.totalRows.toLocaleString()} rows</span>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full bg-indigo-500 transition-all ${data.status === 'MATCHING' ? '' : 'w-1/3 animate-pulse'}`}
              style={data.status === 'MATCHING' ? { width: `${progress}%` } : undefined}
            />
          </div>
        </div>
      )}

      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Matched</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-700">{data.matchedCount.toLocaleString()}</p>
          <p className="text-xs text-slate-500">{matchRate.toFixed(1)}% of {data.totalRows.toLocaleString()} rows</p>
        </div>
        {breakTypes.map((item) => (
          <button
            key={item.type}
            onClick={() => filter(type === item.type ? '' : item.type)}
            aria-pressed={type === item.type}
            className={`rounded-xl border p-4 text-left transition ${
              type === item.type
                ? 'border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100'
                : 'border-slate-200 bg-white hover:border-slate-300'
            }`}
          >
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{item.label}</p>
            <p className={`mt-1 text-2xl font-semibold tabular-nums ${item.count(data) ? 'text-amber-700' : 'text-slate-300'}`}>
              {item.count(data).toLocaleString()}
            </p>
          </button>
        ))}
      </div>

      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">
            Breaks
            {type && (
              <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                {breakTypes.find((item) => item.type === type)?.label}
                <button onClick={() => filter('')} aria-label="Clear type filter" className="hover:text-indigo-950">×</button>
              </span>
            )}
          </h2>
          <div role="tablist" className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm">
            {(['open', 'resolved', ''] as const).map((value) => (
              <button
                key={value || 'all'}
                role="tab"
                aria-selected={state === value}
                onClick={() => filter(type, value)}
                className={`rounded-md px-3 py-1 ${state === value ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'}`}
              >
                {value === 'open' ? 'Open' : value === 'resolved' ? 'Resolved' : 'All'}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 bg-white">
          {breaks.isPending && <p className="px-4 py-10 text-center text-sm text-slate-500">Loading breaks…</p>}
          {breaks.isError && (
            <p role="alert" className="px-4 py-10 text-center text-sm text-rose-600">
              {breaks.error.message}{' '}
              <button onClick={() => breaks.refetch()} className="underline">Try again</button>
            </p>
          )}
          {breaks.isSuccess && !breaks.data.items.length && (
            <p className="px-4 py-10 text-center text-sm text-slate-500">
              {!totalBreaks && !running
                ? 'Every line matched the ledger'
                : state === 'open' ? 'No open breaks here' : 'No breaks match these filters'}
            </p>
          )}
          {breaks.isSuccess && breaks.data.items.length > 0 && (
            <table className={`w-full text-left text-sm ${breaks.isPlaceholderData ? 'opacity-60' : ''}`}>
              <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Reference</th>
                  <th className="px-4 py-3 text-right font-medium">Ledger</th>
                  <th className="px-4 py-3 text-right font-medium">Provider</th>
                  <th className="px-4 py-3 text-right font-medium">Difference</th>
                  <th className="px-4 py-3 font-medium"><span className="sr-only">Resolution</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {breaks.data.items.map((item) => (
                  <tr key={item.id} className="align-top">
                    <td className="whitespace-nowrap px-4 py-3">
                      {breakTypes.find((entry) => entry.type === item.type)?.label}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs">
                        {item.providerReference ?? item.ledgerReference ?? `Row ${item.details.row}`}
                      </span>
                      {item.details.error && <p className="mt-0.5 text-xs text-rose-600">{item.details.error}</p>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {item.expectedAmount ? formatMoney(item.expectedAmount) : '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                      {item.actualAmount ? formatMoney(item.actualAmount) : '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-amber-700">
                      {item.type === 'AMOUNT_MISMATCH' && item.expectedAmount && item.actualAmount
                        ? formatMinor(toMinor(item.actualAmount) - toMinor(item.expectedAmount))
                        : ''}
                    </td>
                    <td className="w-72 px-4 py-3">
                      {item.resolvedAt && (
                        <p className="text-xs text-slate-600">
                          <span className="font-medium text-emerald-700">Resolved</span> · {item.resolutionNote}
                        </p>
                      )}
                      {!item.resolvedAt && resolvingId !== item.id && (
                        <button
                          onClick={() => { setResolvingId(item.id); setNote(''); resolve.reset(); }}
                          className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-50"
                        >
                          Resolve
                        </button>
                      )}
                      {resolvingId === item.id && (
                        <form onSubmit={(e) => submitResolve(e, item.id)} className="space-y-2">
                          <label htmlFor={`note-${item.id}`} className="sr-only">Resolution note</label>
                          <input
                            id={`note-${item.id}`} autoFocus required maxLength={1000} value={note}
                            placeholder="What happened?"
                            onChange={(e) => setNote(e.target.value)}
                            className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs outline-none focus:border-indigo-500"
                          />
                          {resolve.isError && <p className="text-xs text-rose-600">{resolve.error.message}</p>}
                          <div className="flex gap-2">
                            <button
                              type="submit" disabled={resolve.isPending}
                              className="rounded-md bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
                            >
                              {resolve.isPending ? 'Saving…' : 'Save'}
                            </button>
                            <button type="button" onClick={() => setResolvingId(null)} className="text-xs text-slate-500 hover:text-slate-900">
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {breaks.isSuccess && breaks.data.total > 20 && (
          <div className="mt-3 flex items-center justify-between text-sm text-slate-500">
            <span className="tabular-nums">
              {offset + 1}–{offset + breaks.data.items.length} of {breaks.data.total.toLocaleString()}
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => setOffset(offset - 20)} disabled={offset === 0}
                className="rounded-md border border-slate-300 bg-white px-3 py-1 hover:bg-slate-50 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                onClick={() => setOffset(offset + 20)} disabled={offset + 20 >= breaks.data.total}
                className="rounded-md border border-slate-300 bg-white px-3 py-1 hover:bg-slate-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}
