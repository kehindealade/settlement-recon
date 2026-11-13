import { SubmitEvent, useState } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api';
import { auth, useAuth } from '../auth';

export function LoginPage() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { signedIn } = useAuth();
  const [apiKey, setApiKey] = useState('');
  const next = params.get('next')?.startsWith('/') ? params.get('next')! : '/runs';

  const login = useMutation({
    mutationFn: async () => {
      auth.signIn(apiKey.trim());
      try {
        await api.get('/runs?limit=1');
      } catch (error) {
        auth.signOut();
        throw error;
      }
    },
    onSuccess: () => navigate(next, { replace: true }),
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    login.mutate();
  }

  if (signedIn && !login.isPending) return <Navigate to={next} replace />;

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <span className="grid size-10 place-items-center rounded-lg bg-indigo-600 text-sm font-semibold text-white">
          SR
        </span>
        <h1 className="mt-4 text-xl font-semibold">Settlement Recon</h1>
        <p className="mt-1 text-sm text-slate-500">Connect with the API key from apps/api/.env</p>

        <label htmlFor="apiKey" className="mt-6 block text-sm font-medium">API key</label>
        <input
          id="apiKey" type="password" autoComplete="off" required value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
        />

        {login.isError && (
          <p role="alert" className="mt-3 text-sm text-rose-600">
            {login.error.message === 'Invalid API key' ? 'That API key was not accepted' : login.error.message}
          </p>
        )}

        <button
          type="submit" disabled={login.isPending}
          className="mt-6 w-full rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-60"
        >
          {login.isPending ? 'Connecting…' : 'Connect'}
        </button>
      </form>
    </main>
  );
}
