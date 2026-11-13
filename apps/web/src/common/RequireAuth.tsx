import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../auth';

export function RequireAuth() {
  const { signedIn } = useAuth();
  const location = useLocation();

  if (!signedIn) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  return <Outlet />;
}
