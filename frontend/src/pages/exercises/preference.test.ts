import { describe, expect, it } from 'vitest'
import { buildPreference, type Draft, draftFrom } from './preference'
import { preference } from './testData'

const blank: Draft = { target_sets: '', rep_min: '', rep_max: '', rest_seconds: '', weight_increment: '', notes: '' }

describe('buildPreference', () => {
  it('turns empty fields into nulls and leaves the unit off without an increment', () => {
    expect(buildPreference('avoid', blank, 'kg')).toEqual({
      status: 'avoid', target_sets: null, rep_min: null, rep_max: null, rest_seconds: null,
      weight_increment: null, weight_unit: null, notes: null,
    })
  })

  it('parses numbers and attaches the unit to the increment', () => {
    const body = buildPreference('preferred', { ...blank, target_sets: '3', rep_min: '6', rep_max: '10', rest_seconds: '150', weight_increment: '2.5', notes: ' pause ' }, 'lb')
    expect(body).toMatchObject({ target_sets: 3, rep_min: 6, rep_max: 10, rest_seconds: 150, weight_increment: '2.5', weight_unit: 'lb', notes: 'pause' })
  })

  it.each([
    [{ rep_min: '12', rep_max: '8' }, 'Minimum reps must not be more than maximum reps'],
    [{ target_sets: '0' }, 'Sets must be between 1 and 20'],
    [{ rep_min: '2.5' }, 'Sets, reps and rest must be whole numbers'],
    [{ rest_seconds: 'abc' }, 'Sets, reps and rest must be whole numbers'],
    [{ weight_increment: '0' }, 'Weight increment must be above 0'],
  ])('rejects %o', (fields, message) => {
    expect(buildPreference('neutral', { ...blank, ...fields }, 'kg')).toBe(message)
  })

  it('formats a saved preference for the form', () => {
    expect(draftFrom(preference(1, { rep_min: 5, weight_increment: '2.500', weight_unit: 'kg' }))).toMatchObject({
      rep_min: '5', weight_increment: '2.5', rep_max: '',
    })
  })
})
