export type ExerciseCategory =
  | 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'smith_machine'
  | 'bodyweight' | 'kettlebell' | 'resistance_band' | 'cardio' | 'other'

export type MovementPattern =
  | 'horizontal_push' | 'vertical_push' | 'horizontal_pull' | 'vertical_pull' | 'squat' | 'hinge'
  | 'lunge' | 'carry' | 'elbow_flexion' | 'elbow_extension' | 'shoulder_isolation' | 'chest_isolation'
  | 'knee_flexion' | 'knee_extension' | 'calf' | 'core' | 'cardio' | 'other'

export type Mechanics = 'compound' | 'isolation'

export type TrackingMethod =
  | 'weight_reps' | 'reps_only' | 'assisted_bodyweight' | 'weighted_bodyweight' | 'duration' | 'distance_duration'

export interface MuscleGroup {
  id: number
  slug: string
  name: string
  region: 'upper' | 'lower' | 'core'
}

export interface ExerciseSummary {
  id: number
  name: string
  category: ExerciseCategory
  movement_pattern: MovementPattern
  mechanics: Mechanics
  tracking_method: TrackingMethod
  is_custom: boolean
  is_archived: boolean
  primary_muscles: string[]
  secondary_muscles: string[]
}

export interface Exercise extends ExerciseSummary {
  slug: string
  difficulty: 'beginner' | 'intermediate' | 'advanced'
  equipment: string[]
  instructions: string | null
  muscles: { slug: string; name: string; role: 'primary' | 'secondary' }[]
  alternatives: ExerciseSummary[]
}

export interface Page<T> {
  items: T[]
  total: number
  limit: number
  offset: number
}

export interface ExerciseFilters {
  q?: string
  muscle?: string
  muscle_role?: 'primary' | 'secondary'
  category?: ExerciseCategory
  movement_pattern?: MovementPattern
  mechanics?: Mechanics
  equipment?: string
  custom_only?: boolean
  include_archived?: boolean
  limit?: number
  offset?: number
}
