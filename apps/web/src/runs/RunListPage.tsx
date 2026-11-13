import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Run } from './types';
import { StatusBadge } from './StatusBadge';
import { api } from '../api';

export function RunListPage() {
  const navigate = useNavigate();
  const runs = useQuery({
    queryKey: ['runs'],
    queryFn: () => api.get<Run[]>('/runs?limit=50'),
    refetchInterval: (query) =>
      query.state.data?.some((run) => run.status !== 'COMPLETED' && run.status !== 'FAILED') ? 2000 : false,
  });

  if (runs.isPending) return <p className="text-slate-500">Loading runs…</p>;
  if (runs.isError) {
    return (
      <p role="alert" className="text-rose-600">
        {runs.error.message}{' '}
        <button onClick={() => runs.refetch()} className="underline">Try again</button>
      </p>
    );
  }
  if (!runs.data.length) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center">
        <h1 className="text-lg font-semibold">No reconciliation runs yet</h1>
        <p className="mt-1 text-sm text-slate-500">Import your ledger, then upload a provider settlement file</p>
        <div className="mt-6 flex justify-center gap-3">
          <Link to="/ledger" className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50">
            Import ledger
          </Link>
          <Link to="/upload" className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">
            Upload a file
          </Link>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Reconciliation runs</h1>
          <p className="mt-1 text-sm text-slate-500">Each uploaded settlement file is matched line by line against the ledger</p>
        </div>
        <Link to="/upload" className="shrink-0 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500">
          Upload file
        </Link>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Provider</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 text-right font-medium">Rows</th>
              <th className="px-4 py-3 text-right font-medium">Matched</th>
              <th className="px-4 py-3 text-right font-medium">Breaks</th>
              <th className="px-4 py-3 font-medium">Uploaded</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {runs.data.map((run) => {
              const breaks = run.amountMismatchCount + run.missingInLedgerCount +
                run.missingAtProviderCount + run.duplicateCount + run.invalidCount;
              const matchRate = run.totalRows ? Math.round((run.matchedCount / run.totalRows) * 100) : 0;
              return (
                <tr
                  key={run.id}
                  onClick={() => navigate(`/runs/${run.id}`)}
                  className="cursor-pointer hover:bg-slate-50"
                >
                  <td className="px-4 py-3 font-medium">
                    <Link to={`/runs/${run.id}`} onClick={(e) => e.stopPropagation()}>
                      {run.provider.charAt(0) + run.provider.slice(1).toLowerCase()}
                    </Link>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={run.status} /></td>
                  <td className="px-4 py-3 text-right tabular-nums">{run.totalRows.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {run.matchedCount.toLocaleString()}
                    <span className="ml-1 text-slate-400">{matchRate}%</span>
                  </td>
                  <td className={`px-4 py-3 text-right tabular-nums ${breaks ? 'font-medium text-amber-700' : 'text-slate-400'}`}>
                    {breaks.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-slate-500">{new Date(run.createdAt).toLocaleString()}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
