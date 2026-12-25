import { describe, expect, it, vi } from 'vitest'
import { api, ApiError, onSessionEnd, request, setAccessToken } from './api'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('api client', () => {
  it('sends the access token and the refresh cookie', async () => {
    setAccessToken('abc')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(200, { ok: true }))
    await request('/users/me')
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/users/me')
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer abc')
    expect(init?.credentials).toBe('include')
  })

  it('refreshes once on 401 and retries the request', async () => {
    setAccessToken('expired')
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(401, { detail: 'expired' }))
      .mockResolvedValueOnce(json(200, { access_token: 'fresh', token_type: 'bearer', expires_in: 900 }))
      .mockResolvedValueOnce(json(200, { id: 1 }))

    await expect(request('/users/me')).resolves.toEqual({ id: 1 })
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/auth/refresh')
    expect(new Headers(fetchMock.mock.calls[2][1]?.headers).get('Authorization')).toBe('Bearer fresh')
  })

  it('surfaces the API error message', async () => {
    setAccessToken(null)
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(401, { detail: 'Incorrect email or password' }))
    const error = await api.login('a@example.com', 'wrong').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).status).toBe(401)
    expect((error as ApiError).message).toBe('Incorrect email or password')
  })

  it('says that the session has ended when the server refuses to renew it, and only then', async () => {
    const ended = vi.fn()
    const stop = onSessionEnd(ended)
    const expired = () => json(401, { detail: 'Token expired' })
    const fetchMock = vi.spyOn(globalThis, 'fetch')

    // The server is restarting, or cannot be reached: the request fails, and the session may still be good.
    setAccessToken('expired')
    fetchMock.mockResolvedValueOnce(expired()).mockResolvedValueOnce(json(503, { detail: 'Service unavailable' }))
    await expect(request('/users/me')).rejects.toMatchObject({ status: 401 })
    setAccessToken('expired')
    fetchMock.mockResolvedValueOnce(expired()).mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(request('/users/me')).rejects.toMatchObject({ status: 401 })
    expect(ended).not.toHaveBeenCalled()

    // A renewed session has not ended.
    setAccessToken('expired')
    fetchMock
      .mockResolvedValueOnce(expired())
      .mockResolvedValueOnce(json(200, { access_token: 'fresh', token_type: 'bearer', expires_in: 900 }))
      .mockResolvedValueOnce(json(200, { id: 1 }))
    await expect(request('/users/me')).resolves.toEqual({ id: 1 })
    expect(ended).not.toHaveBeenCalled()

    // The refresh cookie is no longer taken: the session is over.
    fetchMock.mockResolvedValueOnce(expired()).mockResolvedValueOnce(json(401, { detail: 'Refresh token expired' }))
    await expect(request('/users/me')).rejects.toMatchObject({ status: 401, message: 'Token expired' })
    expect(ended).toHaveBeenCalledTimes(1)

    // Signing out is not the session ending by itself, and a listener that was stopped hears nothing more.
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }))
    await api.logout()
    expect(ended).toHaveBeenCalledTimes(1)
    stop()
    fetchMock.mockResolvedValueOnce(expired()).mockResolvedValueOnce(json(401, { detail: 'Refresh token expired' }))
    await expect(request('/users/me')).rejects.toMatchObject({ status: 401 })
    expect(ended).toHaveBeenCalledTimes(1)
  })
})
