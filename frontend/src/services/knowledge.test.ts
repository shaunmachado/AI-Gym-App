import { afterEach, describe, expect, it, vi } from 'vitest'
import { knowledgeApi } from './knowledge'

describe('knowledge API', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("sends the device's calendar date with the question", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 24, 23, 30)) // late evening: already the 25th in UTC for half the world
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } }))

    await knowledgeApi.ask('Am I eating enough protein?')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/ai/knowledge/ask')
    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({ question: 'Am I eating enough protein?', today: '2026-12-24' })
  })
})
