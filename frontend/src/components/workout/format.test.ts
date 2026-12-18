import { describe, expect, it } from 'vitest'
import { makeExercise, makeSet, makeWorkout } from '../../pages/workout/testData'
import { workoutsToCsv } from '../../services/workouts'
import { completionChanges, elapsedSeconds, formatClock, formatSet, parseNumber, setLabel } from './format'

describe('workout formatting helpers', () => {
  it('formats clocks', () => {
    expect(formatClock(0)).toBe('0:00')
    expect(formatClock(42 * 60 + 15)).toBe('42:15')
    expect(formatClock(3723)).toBe('1:02:03')
  })

  it('computes elapsed time minus pauses, frozen while paused', () => {
    const base = { started_at: '2026-12-17T17:00:00Z', paused_at: null, ended_at: null, paused_seconds: 120 }
    expect(elapsedSeconds(base, Date.parse('2026-12-17T17:10:00Z'))).toBe(480)
    const paused = { ...base, paused_at: '2026-12-17T17:05:00Z' }
    expect(elapsedSeconds(paused, Date.parse('2026-12-17T18:00:00Z'))).toBe(180)
  })

  it('formats sets with the unit only when it differs', () => {
    expect(formatSet({ weight: '185.00', weight_unit: 'lb', reps: 8, duration_seconds: null }, 'lb')).toBe('185 × 8')
    expect(formatSet({ weight: '82.5', weight_unit: 'kg', reps: 5, duration_seconds: null }, 'lb')).toBe('82.5 kg × 5')
    expect(formatSet({ weight: null, weight_unit: null, reps: 12, duration_seconds: null }, 'lb')).toBe('12 reps')
    expect(formatSet({ weight: null, weight_unit: null, reps: null, duration_seconds: 45 }, 'lb')).toBe('45 s')
  })

  it('labels warm-ups and special sets', () => {
    const sets = [makeSet(1, 0, { set_type: 'warmup' }), makeSet(2, 1), makeSet(3, 2, { set_type: 'drop' })]
    expect(sets.map((_, i) => setLabel(sets, i))).toEqual(['W', '1', '2D'])
  })

  it('fills an empty set from the previous workout, else the rep target', () => {
    expect(completionChanges(makeExercise(3), 0)).toEqual({ is_completed: true, weight: 185, weight_unit: 'lb', reps: 8 })
    const fresh = makeExercise(3, { previous: null })
    expect(completionChanges(fresh, 0)).toEqual({ is_completed: true, reps: 8 })
    const typed = makeExercise(3, { sets: [makeSet(31, 0, { weight: '100', reps: 3 })] })
    expect(completionChanges(typed, 0)).toEqual({ is_completed: true })
  })

  it('parses typed numbers', () => {
    expect(parseNumber('')).toBeNull()
    expect(parseNumber('82,5')).toBe(82.5)
    expect(parseNumber('-1')).toBeUndefined()
    expect(parseNumber('x')).toBeUndefined()
  })

  it('builds the CSV export from completed sets', () => {
    const workout = makeWorkout({
      name: 'Push, heavy',
      status: 'completed',
      exercises: [
        makeExercise(3, {
          sets: [
            makeSet(1, 0, { weight: '185.00', reps: 8, rir: '1.0', is_completed: true, notes: 'said "easy"' }),
            makeSet(2, 1),
          ],
        }),
      ],
    })
    expect(workoutsToCsv([workout]).trim().split('\n')).toEqual([
      'date,workout,exercise,set_number,set_type,weight,unit,reps,rir,rpe,notes',
      '2026-12-17T17:00:00Z,"Push, heavy",Barbell Bench Press,1,working,185,lb,8,1,,"said ""easy"""',
    ])
  })
})
