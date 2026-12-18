import type { Exercise, ExerciseCategory, ExerciseInput, ExerciseSummary, MovementPattern, TrackingMethod } from '../../types/exercise'

/** Equipment types offered in the quick-add form, most common first. */
export const QUICK_CATEGORIES: { value: ExerciseCategory; label: string }[] = [
  { value: 'barbell', label: 'Barbell' },
  { value: 'dumbbell', label: 'Dumbbell' },
  { value: 'cable', label: 'Cable' },
  { value: 'machine', label: 'Machine' },
  { value: 'bodyweight', label: 'Bodyweight' },
  { value: 'smith_machine', label: 'Smith machine' },
  { value: 'kettlebell', label: 'Kettlebell' },
  { value: 'resistance_band', label: 'Band' },
  { value: 'cardio', label: 'Cardio' },
  { value: 'other', label: 'Other' },
]

export const QUICK_TRACKING: { value: TrackingMethod; label: string }[] = [
  { value: 'weight_reps', label: 'Weight & reps' },
  { value: 'reps_only', label: 'Reps only' },
  { value: 'duration', label: 'Time' },
  { value: 'distance_duration', label: 'Distance & time' },
]

// The movement pattern implied by an exercise's main muscle (used when the user does not pick one).
const PATTERN_BY_MUSCLE: Record<string, MovementPattern> = {
  chest: 'horizontal_push',
  front_delts: 'vertical_push',
  side_delts: 'shoulder_isolation',
  rear_delts: 'shoulder_isolation',
  lats: 'vertical_pull',
  upper_back: 'horizontal_pull',
  traps: 'shoulder_isolation',
  biceps: 'elbow_flexion',
  triceps: 'elbow_extension',
  forearms: 'other',
  quads: 'squat',
  hamstrings: 'hinge',
  glutes: 'hinge',
  adductors: 'lunge',
  calves: 'calf',
  lower_back: 'hinge',
  abs: 'core',
  obliques: 'core',
  cardio: 'cardio',
}

/** Sensible tracking method for an equipment type. */
export function defaultTracking(category: ExerciseCategory): TrackingMethod {
  if (category === 'cardio') return 'distance_duration'
  if (category === 'bodyweight') return 'reps_only'
  return 'weight_reps'
}

/**
 * Turn the few quick-add answers into a full custom exercise. Movement pattern and
 * compound/isolation are inferred; everything can be refined later in the library.
 */
export function buildQuickExercise(input: {
  name: string
  category: ExerciseCategory
  muscles: string[]
  tracking: TrackingMethod
}): ExerciseInput {
  const pattern: MovementPattern =
    input.category === 'cardio' ? 'cardio' : (PATTERN_BY_MUSCLE[input.muscles[0]] ?? 'other')
  const compoundPatterns: MovementPattern[] = [
    'horizontal_push', 'vertical_push', 'horizontal_pull', 'vertical_pull', 'squat', 'hinge', 'lunge', 'carry', 'cardio',
  ]
  return {
    name: input.name.trim(),
    category: input.category,
    movement_pattern: pattern,
    mechanics: input.muscles.length > 1 || compoundPatterns.includes(pattern) ? 'compound' : 'isolation',
    difficulty: 'beginner',
    tracking_method: input.tracking,
    equipment: [],
    instructions: null,
    primary_muscles: input.muscles,
    secondary_muscles: [],
    alternative_ids: [],
  }
}

export function toSummary(exercise: Exercise): ExerciseSummary {
  const { id, name, category, movement_pattern, mechanics, tracking_method, is_custom, is_archived } = exercise
  return {
    id, name, category, movement_pattern, mechanics, tracking_method, is_custom, is_archived,
    primary_muscles: exercise.primary_muscles,
    secondary_muscles: exercise.secondary_muscles,
  }
}
