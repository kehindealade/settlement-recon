import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Link, Navigate, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Layout } from './common/Layout';
import { RequireAuth } from './common/RequireAuth';
import { LoginPage } from './auth/LoginPage';
import { RunListPage } from './runs/RunListPage';
import { RunDetailPage } from './runs/RunDetailPage';
import { UploadPage } from './settlement/UploadPage';
import { LedgerImportPage } from './ledger/LedgerImportPage';
import { SamplesPage } from './samples/SamplesPage';
import './app.css';

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <Layout />,
        children: [
          { path: '/', element: <Navigate to="/runs" replace /> },
          { path: '/runs', element: <RunListPage /> },
          { path: '/runs/:id', element: <RunDetailPage /> },
          { path: '/upload', element: <UploadPage /> },
          { path: '/ledger', element: <LedgerImportPage /> },
          { path: '/samples', element: <SamplesPage /> },
        ],
      },
    ],
  },
  {
    path: '*',
    element: (
      <main className="mx-auto max-w-md px-4 py-24 text-center">
        <h1 className="text-xl font-semibold">Page not found</h1>
        <Link to="/runs" className="mt-4 inline-block text-indigo-600 hover:underline">Back to runs</Link>
      </main>
    ),
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
