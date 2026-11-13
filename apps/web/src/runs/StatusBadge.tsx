import { RunStatus } from './types';

const styles: Record<RunStatus, string> = {
  QUEUED: 'bg-slate-100 text-slate-700',
  PARSING: 'bg-sky-100 text-sky-800',
  MATCHING: 'bg-sky-100 text-sky-800',
  FINALIZING: 'bg-sky-100 text-sky-800',
  COMPLETED: 'bg-emerald-100 text-emerald-800',
  FAILED: 'bg-rose-100 text-rose-800',
};

export function StatusBadge({ status }: { status: RunStatus }) {
  const running = status !== 'COMPLETED' && status !== 'FAILED';
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${styles[status]}`}>
      {running && <span className="size-1.5 animate-pulse rounded-full bg-current" />}
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}
