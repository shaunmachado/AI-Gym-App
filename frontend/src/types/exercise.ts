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

export type Difficulty = 'beginner' | 'intermediate' | 'advanced'

export type PreferenceStatus = 'preferred' | 'neutral' | 'avoid'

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
  difficulty: Difficulty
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

/** Body of POST /exercises (a custom exercise). Muscles are muscle-group slugs. */
export interface ExerciseInput {
  name: string
  category: ExerciseCategory
  movement_pattern: MovementPattern
  mechanics: Mechanics
  difficulty: Difficulty
  tracking_method: TrackingMethod
  equipment: string[]
  instructions: string | null
  primary_muscles: string[]
  secondary_muscles: string[]
  alternative_ids: number[]
}

/** Body of PATCH /exercises/{id}: any subset of the fields, plus archiving. */
export type ExerciseUpdate = Partial<ExerciseInput> & { is_archived?: boolean }

/** Body of PUT /exercises/{id}/preference (full replacement). */
export interface ExercisePreferenceInput {
  status: PreferenceStatus
  target_sets: number | null
  rep_min: number | null
  rep_max: number | null
  rest_seconds: number | null
  weight_increment: string | null
  weight_unit: 'kg' | 'lb' | null
  notes: string | null
}

export interface ExercisePreference extends ExercisePreferenceInput {
  exercise_id: number
  exercise_name: string
  /** null when nothing is saved yet (the values are defaults). */
  updated_at: string | null
}
