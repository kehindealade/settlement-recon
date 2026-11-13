import { NavLink, Outlet, useNavigate } from 'react-router';
import { auth } from '../auth';

function linkClass({ isActive }: { isActive: boolean }) {
  return `rounded-md px-3 py-1.5 text-sm font-medium ${
    isActive ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
  }`;
}

export function Layout() {
  const navigate = useNavigate();

  function logout() {
    auth.signOut();
    navigate('/login');
  }

  return (
    <>
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
          <NavLink to="/runs" className="flex items-center gap-2 font-semibold">
            <span className="grid size-7 place-items-center rounded-md bg-indigo-600 text-xs text-white">SR</span>
            <span className="hidden sm:inline">Settlement Recon</span>
          </NavLink>
          <nav className="flex gap-1">
            <NavLink to="/runs" end className={linkClass}>Runs</NavLink>
            <NavLink to="/upload" className={linkClass}>Upload</NavLink>
            <NavLink to="/ledger" className={linkClass}>Ledger</NavLink>
            <NavLink to="/samples" className={linkClass}>Sample data</NavLink>
          </nav>
          <button onClick={logout} className="ml-auto text-sm text-slate-500 hover:text-slate-900">
            Sign out
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
    </>
  );
}
