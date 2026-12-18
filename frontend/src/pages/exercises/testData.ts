import type { Exercise, ExercisePreference, ExerciseSummary, MuscleGroup } from '../../types/exercise'

export const MUSCLES: MuscleGroup[] = [
  { id: 1, slug: 'chest', name: 'Chest', region: 'upper' },
  { id: 2, slug: 'triceps', name: 'Triceps', region: 'upper' },
  { id: 3, slug: 'quads', name: 'Quads', region: 'lower' },
]

export function summary(id: number, name: string, overrides: Partial<ExerciseSummary> = {}): ExerciseSummary {
  return {
    id,
    name,
    category: 'barbell',
    movement_pattern: 'horizontal_push',
    mechanics: 'compound',
    tracking_method: 'weight_reps',
    is_custom: false,
    is_archived: false,
    primary_muscles: ['chest'],
    secondary_muscles: ['triceps'],
    ...overrides,
  }
}

export function detail(id: number, name: string, overrides: Partial<Exercise> = {}): Exercise {
  return {
    ...summary(id, name),
    slug: name.toLowerCase().replace(/\s+/g, '-'),
    difficulty: 'beginner',
    equipment: ['barbell', 'bench'],
    instructions: 'Lower to the chest and press.',
    muscles: [
      { slug: 'chest', name: 'Chest', role: 'primary' },
      { slug: 'triceps', name: 'Triceps', role: 'secondary' },
    ],
    alternatives: [summary(2, 'Dumbbell Bench Press', { category: 'dumbbell' })],
    ...overrides,
  }
}

export function preference(exerciseId: number, overrides: Partial<ExercisePreference> = {}): ExercisePreference {
  return {
    exercise_id: exerciseId,
    exercise_name: 'Barbell Bench Press',
    status: 'neutral',
    target_sets: null,
    rep_min: null,
    rep_max: null,
    rest_seconds: null,
    weight_increment: null,
    weight_unit: null,
    notes: null,
    updated_at: null,
    ...overrides,
  }
}
