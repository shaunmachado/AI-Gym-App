import type { FitnessGoal, Goal, TokenResponse, User } from '../types/api'

const BASE = '/api/v1'

/** Error carrying the HTTP status and the API's `detail` message. */
export class ApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// The access token lives only in memory. The refresh token is an HttpOnly cookie
// the browser sends to /api/v1/auth automatically, so scripts can never read it.
let accessToken: string | null = null
let refreshInFlight: Promise<boolean> | null = null

export function setAccessToken(token: string | null) {
  accessToken = token
}

// Told when the session ends without the user signing out.
const sessionEndListeners = new Set<() => void>()

/** Run `listener` whenever the session ends by itself: the server no longer renews it (it ran out, or it
 * was signed out or revoked somewhere else). Returns the function that stops telling it. */
export function onSessionEnd(listener: () => void): () => void {
  sessionEndListeners.add(listener)
  return () => {
    sessionEndListeners.delete(listener)
  }
}

async function errorFrom(response: Response): Promise<ApiError> {
  let message = response.statusText || 'Request failed'
  try {
    const body = await response.json()
    if (typeof body.detail === 'string') message = body.detail
    else if (Array.isArray(body.detail) && body.detail[0]?.msg) message = body.detail[0].msg
  } catch {
    /* non-JSON error body */
  }
  return new ApiError(response.status, message)
}

/** Exchange the refresh cookie for a new access token. Concurrent callers share one request. */
export function refreshSession(): Promise<boolean> {
  refreshInFlight ??= fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then(async (response) => {
      if (!response.ok) {
        setAccessToken(null)
        // 401 is the server refusing the refresh cookie: the session is over. Any other answer (the server
        // is down or restarting) says nothing about the session, which may well be renewed a moment later.
        if (response.status === 401) sessionEndListeners.forEach((listener) => listener())
        return false
      }
      setAccessToken(((await response.json()) as TokenResponse).access_token)
      return true
    })
    .catch(() => false)
    .finally(() => {
      refreshInFlight = null
    })
  return refreshInFlight
}

export async function request<T>(path: string, init: RequestInit = {}, retry = true): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)

  const response = await fetch(`${BASE}${path}`, { ...init, headers, credentials: 'include' })
  if (response.status === 401 && retry && !path.startsWith('/auth/')) {
    if (await refreshSession()) return request<T>(path, init, false)
  }
  if (!response.ok) throw await errorFrom(response)
  return (response.status === 204 ? undefined : await response.json()) as T
}

export const api = {
  register: (email: string, password: string, displayName?: string) =>
    request<User>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, display_name: displayName || null }),
    }),

  async login(email: string, password: string) {
    const tokens = await request<TokenResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    setAccessToken(tokens.access_token)
  },

  async logout() {
    try {
      await request<void>('/auth/logout', { method: 'POST' })
    } finally {
      setAccessToken(null)
    }
  },

  me: () => request<User>('/users/me'),

  setGoals: (goals: FitnessGoal[], primary?: FitnessGoal) =>
    request<Goal[]>('/users/me/goals', { method: 'PUT', body: JSON.stringify({ goals, primary }) }),
}
