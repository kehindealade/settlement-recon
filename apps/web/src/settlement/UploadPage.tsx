import { DragEvent, SubmitEvent, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Provider } from '../runs/types';
import { api } from '../api';

const providers: Array<{ value: Provider; label: string; columns: string }> = [
  { value: 'PAYSTACK', label: 'Paystack', columns: 'reference, amount (kobo), fee, currency, paid_at' },
  { value: 'FLUTTERWAVE', label: 'Flutterwave', columns: 'tx_ref, amount (naira), charged_fee, currency, created_at' },
  { value: 'VFD', label: 'VFD', columns: 'transactionRef, amount (naira), charges, transactionDate' },
];

export function UploadPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [provider, setProvider] = useState<Provider | ''>('');
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);

  const upload = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.append('provider', provider);
      form.append('file', file!);
      return api.post<{ runId: string; duplicate: boolean }>('/settlement-files', form);
    },
    onSuccess: ({ runId, duplicate }) => {
      queryClient.invalidateQueries({ queryKey: ['runs'] });
      navigate(`/runs/${runId}`, { state: { duplicate } });
    },
  });

  function drop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (!event.dataTransfer.files.length || !input.current) return;
    input.current.files = event.dataTransfer.files;
    setFile(event.dataTransfer.files[0]);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    upload.mutate();
  }

  return (
    <form onSubmit={submit} className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-semibold">Upload a settlement file</h1>
      <p className="mt-1 text-sm text-slate-500">
        The file is reconciled in the background. Uploading the same file twice opens the first run.
      </p>

      <fieldset className="mt-8">
        <legend className="text-sm font-medium">Provider</legend>
        <div className="mt-2 grid gap-3 sm:grid-cols-3">
          {providers.map((item) => (
            <label
              key={item.value}
              className={`cursor-pointer rounded-xl border bg-white p-4 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-200 ${
                provider === item.value ? 'border-indigo-500 ring-2 ring-indigo-100' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <input
                type="radio" name="provider" value={item.value} required className="sr-only"
                checked={provider === item.value} onChange={() => setProvider(item.value)}
              />
              <span className="block font-medium">{item.label}</span>
              <span className="mt-1 block text-xs text-slate-500">{item.columns}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <label htmlFor="file" className="mt-6 block text-sm font-medium">Settlement file</label>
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
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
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

      {upload.isError && (
        <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {upload.error.message}
        </p>
      )}

      <button
        type="submit" disabled={upload.isPending}
        className="mt-6 rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
      >
        {upload.isPending ? 'Uploading…' : 'Upload and reconcile'}
      </button>
    </form>
  );
}
