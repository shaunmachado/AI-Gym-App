import { describe, expect, it, vi } from 'vitest'
import { moveItem, programsApi, repRange, templatesApi, weekdayName } from './programs'

const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

describe('program helpers', () => {
  it('moves items without mutating the input', () => {
    const items = [1, 2, 3, 4]
    expect(moveItem(items, 0, 2)).toEqual([2, 3, 1, 4])
    expect(moveItem(items, 3, 0)).toEqual([4, 1, 2, 3])
    expect(moveItem(items, 1, 9)).toEqual(items)
    expect(items).toEqual([1, 2, 3, 4])
  })

  it('names ISO weekdays and formats rep ranges', () => {
    expect(weekdayName(1)).toBe('Monday')
    expect(weekdayName(7)).toBe('Sunday')
    expect(weekdayName(null)).toBeNull()
    expect(repRange(8, 12)).toBe('8-12')
    expect(repRange(5, 5)).toBe('5')
    expect(repRange(null, null)).toBe('')
  })
})

describe('programs API', () => {
  it('lists archived programs only when asked', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(200, []))
    await programsApi.list()
    await programsApi.list(true)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/programs')
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/programs?include_archived=true')
  })

  it('sends the exercise order as template_exercise_ids', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(200, { id: 7 }))
    await templatesApi.reorderExercises(7, [3, 1, 2])
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toBe('/api/v1/templates/7/exercise-order')
    expect(init?.method).toBe('PUT')
    expect(JSON.parse(String(init?.body))).toEqual({ template_exercise_ids: [3, 1, 2] })
  })

  it('archives with DELETE and passes ?today to next-workout', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(204, null))
      .mockResolvedValueOnce(json(200, { template: null, reason: 'rest_day' }))
    await expect(programsApi.archive(3)).resolves.toBeUndefined()
    expect(fetchMock.mock.calls[0][1]?.method).toBe('DELETE')
    await expect(programsApi.nextWorkout('2026-12-14')).resolves.toEqual({ template: null, reason: 'rest_day' })
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/programs/active/next-workout?today=2026-12-14')
  })
})
