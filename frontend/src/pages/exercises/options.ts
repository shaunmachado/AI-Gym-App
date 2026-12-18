import type { Difficulty, ExerciseCategory, Mechanics, MovementPattern, PreferenceStatus, TrackingMethod } from '../../types/exercise'

export const CATEGORIES: ExerciseCategory[] = [
  'barbell', 'dumbbell', 'cable', 'machine', 'smith_machine',
  'bodyweight', 'kettlebell', 'resistance_band', 'cardio', 'other',
]

export const MOVEMENT_PATTERNS: MovementPattern[] = [
  'horizontal_push', 'vertical_push', 'horizontal_pull', 'vertical_pull', 'squat', 'hinge', 'lunge', 'carry',
  'elbow_flexion', 'elbow_extension', 'shoulder_isolation', 'chest_isolation', 'knee_flexion', 'knee_extension',
  'calf', 'core', 'cardio', 'other',
]

export const MECHANICS: Mechanics[] = ['compound', 'isolation']

export const DIFFICULTIES: Difficulty[] = ['beginner', 'intermediate', 'advanced']

export const TRACKING_METHODS: TrackingMethod[] = [
  'weight_reps', 'reps_only', 'assisted_bodyweight', 'weighted_bodyweight', 'duration', 'distance_duration',
]

export const TRACKING_LABELS: Record<TrackingMethod, string> = {
  weight_reps: 'Weight and reps',
  reps_only: 'Reps only',
  assisted_bodyweight: 'Assisted bodyweight',
  weighted_bodyweight: 'Weighted bodyweight',
  duration: 'Duration',
  distance_duration: 'Distance and duration',
}

export const STATUS_LABELS: Record<PreferenceStatus, string> = {
  preferred: 'Prefer',
  neutral: 'Neutral',
  avoid: 'Avoid',
}

export const PAGE_SIZE = 30
