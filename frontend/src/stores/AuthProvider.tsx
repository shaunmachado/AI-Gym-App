import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { forgetEditorDrafts } from '../components/nutrition/library/editorDraft'
import { api, onSessionEnd, refreshSession } from '../services/api'
import type { User } from '../types/api'
import { AuthContext, type AuthState } from './auth-context'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  // Unsaved recipe and meal drafts are kept in the browser tab. They go when the session does: here when the
  // server no longer renews it (also when that turns out while restoring it below), and in `logout`.
  // A session that could not be renewed because the server was not reached may still be good, so its drafts
  // stay for the reload that finds it again. They go when somebody else turns out to be signed in instead.
  useEffect(() => onSessionEnd(() => forgetEditorDrafts()), [])

  // Restore the session from the refresh cookie after a reload.
  useEffect(() => {
    let cancelled = false
    refreshSession()
      .then(async (ok) => {
        if (!ok || cancelled) return
        const restored = await api.me()
        forgetEditorDrafts(restored.id)
        setUser(restored)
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
    const signedIn = await api.me()
    forgetEditorDrafts(signedIn.id)
    setUser(signedIn)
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
    // Right before the screens that keep drafts go away with the user, so none of them keeps one again.
    forgetEditorDrafts()
    setUser(null)
  }, [])

  const reloadUser = useCallback(async () => setUser(await api.me()), [])

  const value = useMemo<AuthState>(
    () => ({ user, loading, login, register, logout, reloadUser }),
    [user, loading, login, register, logout, reloadUser],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
