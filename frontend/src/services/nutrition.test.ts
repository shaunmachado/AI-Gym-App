import { describe, expect, it, vi } from 'vitest'
import { ApiError } from './api'
import { nutritionApi } from './nutrition'

const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

describe('nutrition API', () => {
  it('looks up barcodes and searches foods, with no q for recent foods', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(200, []))
    await nutritionApi.foodByBarcode('5000112637922')
    await nutritionApi.searchFoods('  oat milk ')
    await nutritionApi.searchFoods()
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([
      '/api/v1/nutrition/foods/barcode/5000112637922',
      '/api/v1/nutrition/foods?q=oat+milk&limit=20',
      '/api/v1/nutrition/foods?limit=20',
    ])
  })

  it('surfaces a 404 barcode miss as an ApiError with its status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(404, { detail: 'No product found' }))
    const error = await nutritionApi.foodByBarcode('12345678').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).status).toBe(404)
    expect((error as ApiError).message).toBe('No product found')
  })

  it('reads a day and writes log entries', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json(200, { date: '2026-12-20' }))
      .mockResolvedValueOnce(json(201, { id: 1 }))
      .mockResolvedValueOnce(json(200, { id: 1 }))
      .mockResolvedValueOnce(json(204, null))
    await nutritionApi.day('2026-12-20')
    await nutritionApi.addEntry({ food_id: 3, eaten_on: '2026-12-20', meal: 'lunch', quantity: 1.5, unit: 'serving' })
    await nutritionApi.updateEntry(1, { quantity: 2, unit: 'serving' })
    await expect(nutritionApi.deleteEntry(1)).resolves.toBeUndefined()

    const [dayUrl] = fetchMock.mock.calls[0]
    expect(dayUrl).toBe('/api/v1/nutrition/log?date=2026-12-20')
    const [addUrl, addInit] = fetchMock.mock.calls[1]
    expect(addUrl).toBe('/api/v1/nutrition/log')
    expect(addInit?.method).toBe('POST')
    expect(JSON.parse(String(addInit?.body))).toEqual({
      food_id: 3,
      eaten_on: '2026-12-20',
      meal: 'lunch',
      quantity: 1.5,
      unit: 'serving',
    })
    expect(fetchMock.mock.calls[2][0]).toBe('/api/v1/nutrition/log/1')
    expect(fetchMock.mock.calls[2][1]?.method).toBe('PATCH')
    expect(fetchMock.mock.calls[3][1]?.method).toBe('DELETE')
  })

  it('creates foods, sets targets and asks for a summary', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json(200, {}))
    await nutritionApi.createFood({ name: 'Oats', basis: 'g', per_100: { energy_kcal: 379 } })
    await nutritionApi.setTargets({ energy_kcal: 2200, protein_g: 160, carbs_g: null, fat_g: null })
    await nutritionApi.summary('2026-12-20', 30)
    // @ts-expect-error the end date is required: without it the API uses the server's UTC date, not the user's day
    void (() => nutritionApi.summary())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/v1/nutrition/foods')
    expect(fetchMock.mock.calls[0][1]?.method).toBe('POST')
    expect(fetchMock.mock.calls[1][0]).toBe('/api/v1/nutrition/targets')
    expect(fetchMock.mock.calls[1][1]?.method).toBe('PUT')
    expect(fetchMock.mock.calls[2][0]).toBe('/api/v1/nutrition/summary?days=30&end=2026-12-20')
  })
})
