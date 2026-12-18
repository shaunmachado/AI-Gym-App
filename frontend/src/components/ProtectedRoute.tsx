import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '../stores/auth-context'

export function ProtectedRoute() {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) {
    return <div className="grid min-h-dvh place-items-center text-muted">Loading…</div>
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <Outlet />
}
