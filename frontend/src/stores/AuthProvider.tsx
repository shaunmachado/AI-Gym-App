import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, refreshSession } from '../services/api'
import type { User } from '../types/api'
import { AuthContext, type AuthState } from './auth-context'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  // Restore the session from the refresh cookie after a reload.
  useEffect(() => {
    let cancelled = false
    refreshSession()
      .then(async (ok) => {
        if (ok && !cancelled) setUser(await api.me())
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    await api.login(email, password)
    setUser(await api.me())
  }, [])

  const register = useCallback(
    async (email: string, password: string, displayName?: string) => {
      await api.register(email, password, displayName)
      await login(email, password)
    },
    [login],
  )

  const logout = useCallback(async () => {
    await api.logout().catch(() => undefined)
    setUser(null)
  }, [])

  const reloadUser = useCallback(async () => setUser(await api.me()), [])

  const value = useMemo<AuthState>(
    () => ({ user, loading, login, register, logout, reloadUser }),
    [user, loading, login, register, logout, reloadUser],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
