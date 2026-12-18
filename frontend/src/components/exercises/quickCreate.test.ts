import { describe, expect, it } from 'vitest'
import { buildQuickExercise, defaultTracking } from './quickCreate'

describe('quick exercise creation', () => {
  it('infers pattern and mechanics from the main muscle', () => {
    const curl = buildQuickExercise({ name: ' Spider Curl ', category: 'dumbbell', muscles: ['biceps'], tracking: 'weight_reps' })
    expect(curl).toMatchObject({ name: 'Spider Curl', movement_pattern: 'elbow_flexion', mechanics: 'isolation' })

    const press = buildQuickExercise({ name: 'Landmine Press', category: 'barbell', muscles: ['front_delts'], tracking: 'weight_reps' })
    expect(press).toMatchObject({ movement_pattern: 'vertical_push', mechanics: 'compound', primary_muscles: ['front_delts'] })

    const multi = buildQuickExercise({ name: 'Thing', category: 'cable', muscles: ['side_delts', 'traps'], tracking: 'weight_reps' })
    expect(multi.mechanics).toBe('compound')
  })

  it('handles cardio and bodyweight defaults', () => {
    expect(defaultTracking('cardio')).toBe('distance_duration')
    expect(defaultTracking('bodyweight')).toBe('reps_only')
    expect(defaultTracking('machine')).toBe('weight_reps')
    const ski = buildQuickExercise({ name: 'Ski Erg', category: 'cardio', muscles: ['cardio'], tracking: 'distance_duration' })
    expect(ski.movement_pattern).toBe('cardio')
  })
})
