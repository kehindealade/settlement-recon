import { DragEvent, SubmitEvent, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api';

export function LedgerImportPage() {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);

  const importLedger = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('file', file!);
      return api.post<{ received: number; inserted: number; skipped: number }>('/ledger/import', form);
    },
  });

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (!event.dataTransfer.files.length || !input.current) return;
    input.current.files = event.dataTransfer.files;
    setFile(event.dataTransfer.files[0]);
    importLedger.reset();
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    importLedger.mutate();
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-semibold">Import ledger entries</h1>
      <p className="mt-1 text-sm text-slate-500">
        Entries already imported are skipped. One bad row rejects the whole file, so nothing is half imported.
      </p>
      <p className="mt-4 rounded-lg bg-slate-100 px-4 py-3 font-mono text-xs text-slate-700">
        reference,provider,amount,currency,transaction_date
      </p>

      <label htmlFor="file" className="mt-6 block text-sm font-medium">Ledger file</label>
      <label
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
        className={`mt-2 flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
          dragging ? 'border-indigo-500 bg-indigo-50' : 'border-slate-300 bg-white hover:border-slate-400'
        }`}
      >
        <input
          ref={input} id="file" type="file" accept=".csv,text/csv" required className="sr-only"
          onChange={(e) => { setFile(e.target.files?.[0] ?? null); importLedger.reset(); }}
        />
        {file ? (
          <>
            <span className="font-medium">{file.name}</span>
            <span className="mt-1 text-xs text-slate-500">{(file.size / 1024).toFixed(1)} KB · click to choose another</span>
          </>
        ) : (
          <>
            <span className="font-medium">Drop a CSV here or click to choose</span>
            <span className="mt-1 text-xs text-slate-500">Up to 200 MB</span>
          </>
        )}
      </label>

      {importLedger.isError && (
        <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {importLedger.error.message}
        </p>
      )}

      {importLedger.isSuccess && (
        <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-sm font-medium text-emerald-800">Ledger imported</p>
          <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
            <div>
              <dt className="text-xs text-emerald-700">Rows read</dt>
              <dd className="text-lg font-semibold tabular-nums">{importLedger.data.received.toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-xs text-emerald-700">Inserted</dt>
              <dd className="text-lg font-semibold tabular-nums">{importLedger.data.inserted.toLocaleString()}</dd>
            </div>
            <div>
              <dt className="text-xs text-emerald-700">Already there</dt>
              <dd className="text-lg font-semibold tabular-nums">{importLedger.data.skipped.toLocaleString()}</dd>
            </div>
          </dl>
          <Link to="/upload" className="mt-4 inline-block text-sm font-medium text-indigo-600 hover:underline">
            Upload a settlement file →
          </Link>
        </div>
      )}

      <button
        type="submit" disabled={importLedger.isPending}
        className="mt-6 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
      >
        {importLedger.isPending ? 'Importing…' : 'Import ledger'}
      </button>
    </form>
  );
}
