import { describe, expect, it } from 'vitest'
import type { PersonalRecord } from '../types/analytics'
import { describeRecord, formatNumber, formatPct, formatShortDate } from './analytics'
import { muscleChartRows, parseOptionalNumber } from '../pages/progress/progressData'

const record = (overrides: Partial<PersonalRecord>): PersonalRecord => ({
  id: 1,
  exercise_id: 1,
  exercise_name: 'Barbell Bench Press',
  record_type: 'max_weight',
  value: 180,
  unit: 'lb',
  weight: 180,
  reps: 8,
  is_estimate: false,
  workout_set_id: 1,
  session_id: 1,
  achieved_at: '2026-12-08T18:00:00Z',
  ...overrides,
})

describe('formatting', () => {
  it('formats numbers compactly', () => {
    expect(formatNumber(2625)).toBe('2,625')
    expect(formatNumber(221.666, 1)).toBe('221.7')
    expect(formatNumber(12345)).toBe('12.3k')
    expect(formatNumber(20000)).toBe('20k')
    expect(formatNumber(null)).toBe('—')
  })

  it('formats signed percentages', () => {
    expect(formatPct(16)).toBe('+16%')
    expect(formatPct(-2.54)).toBe('\u22122.5%')
    expect(formatPct(0)).toBe('0%')
    expect(formatPct(null)).toBe('—')
  })

  it('does not shift plain dates across time zones', () => {
    expect(formatShortDate('2026-12-08')).toBe('Dec 8')
  })

  it('describes each record type', () => {
    expect(describeRecord(record({}))).toBe('180 lb × 8')
    expect(describeRecord(record({ record_type: 'estimated_1rm', value: 228, is_estimate: true }))).toBe('Est. 228 lb')
    expect(describeRecord(record({ record_type: 'max_set_volume', value: 1440 }))).toBe('1,440 lb in one set')
    expect(describeRecord(record({ record_type: 'max_reps_at_weight', value: 8 }))).toBe('8 reps at 180 lb')
    expect(describeRecord(record({ record_type: 'max_reps_at_weight', value: 25, weight: null }))).toBe('25 reps')
  })
})

describe('progress helpers', () => {
  it('parses optional numbers', () => {
    expect(parseOptionalNumber('')).toBeNull()
    expect(parseOptionalNumber('  ')).toBeNull()
    expect(parseOptionalNumber('182.4')).toBe(182.4)
    expect(parseOptionalNumber('abc')).toBeNull()
  })

  it('weights indirect sets by half in the muscle chart', () => {
    const rows = muscleChartRows({
      indirect_set_weight: 0.5,
      muscles: [{ name: 'Triceps', weekly_direct_sets: 2, weekly_indirect_sets: 3 }],
    } as never)
    expect(rows).toEqual([{ name: 'Triceps', direct: 2, indirect: 1.5 }])
  })
})
