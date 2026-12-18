import { describe, expect, it, vi } from 'vitest'
import { setAccessToken } from './api'
import { exercisesApi } from './exercises'

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

describe('exercisesApi', () => {
  it('builds list queries from filters', async () => {
    setAccessToken('t')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(200, { items: [], total: 0, limit: 30, offset: 0 }))
    await exercisesApi.list({ q: 'press', muscle: 'chest', custom_only: true, category: undefined, limit: 30 })
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/exercises?q=press&muscle=chest&custom_only=true&limit=30')
  })

  it('archives with a PATCH and saves preferences with a PUT', async () => {
    setAccessToken('t')
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(200, {}))
    await exercisesApi.setArchived(5, true)
    await exercisesApi.setPreference(5, {
      status: 'preferred', target_sets: 3, rep_min: 8, rep_max: 12, rest_seconds: 90,
      weight_increment: '2.5', weight_unit: 'kg', notes: null,
    })
    const [archiveUrl, archiveInit] = fetchMock.mock.calls[0]
    expect(archiveUrl).toBe('/api/v1/exercises/5')
    expect(archiveInit?.method).toBe('PATCH')
    expect(JSON.parse(String(archiveInit?.body))).toEqual({ is_archived: true })
    const [prefUrl, prefInit] = fetchMock.mock.calls[1]
    expect(prefUrl).toBe('/api/v1/exercises/5/preference')
    expect(prefInit?.method).toBe('PUT')
    expect(JSON.parse(String(prefInit?.body)).rep_max).toBe(12)
  })
})
