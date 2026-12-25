import { afterEach, describe, expect, it, vi } from 'vitest'
import { isoDate, todayIso } from './dates'

describe('local calendar dates', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('formats the local day with zero padding', () => {
    expect(isoDate(new Date(2026, 0, 5, 12))).toBe('2026-01-05')
  })

  it('uses the device date at both ends of the day, when the UTC date can differ', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 24, 0, 30))
    expect(todayIso()).toBe('2026-12-24')
    vi.setSystemTime(new Date(2026, 11, 24, 23, 30))
    expect(todayIso()).toBe('2026-12-24')
  })
})
