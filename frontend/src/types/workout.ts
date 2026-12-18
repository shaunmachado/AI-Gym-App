import type { WeightUnit } from './api'
import type { TrackingMethod } from './exercise'

export type { Page } from './exercise'

export type SetType = 'warmup' | 'working' | 'drop' | 'failure' | 'backoff' | 'amrap'
export type WorkoutStatus = 'in_progress' | 'paused' | 'completed' | 'abandoned'

/** Decimal values come from the API as strings (e.g. "185.00"). */
export type Decimal = string

export interface WorkoutSet {
  id: number
  position: number
  set_type: SetType
  weight: Decimal | null
  weight_unit: WeightUnit | null
  reps: number | null
  duration_seconds: number | null
  distance_m: Decimal | null
  rir: Decimal | null
  rpe: Decimal | null
  is_completed: boolean
  completed_at: string | null
  notes: string | null
}

export interface PreviousSet {
  position: number
  set_type: SetType
  weight: Decimal | null
  weight_unit: WeightUnit | null
  reps: number | null
  duration_seconds: number | null
  distance_m: Decimal | null
  rir: Decimal | null
  rpe: Decimal | null
}

export interface PreviousPerformance {
  session_id: number
  session_name: string
  date: string
  sets: PreviousSet[]
}

export interface WorkoutExercise {
  id: number
  exercise_id: number
  exercise_name: string
  tracking_method: TrackingMethod
  template_exercise_id: number | null
  position: number
  target_sets: number | null
  rep_min: number | null
  rep_max: number | null
  rest_seconds: number | null
  superset_group: number | null
  notes: string | null
  sets: WorkoutSet[]
  previous: PreviousPerformance | null
}

export interface WorkoutSummary {
  id: number
  client_id: string
  template_id: number | null
  program_version_id: number | null
  name: string
  status: WorkoutStatus
  started_at: string
  ended_at: string | null
  /** When the current pause began (only while paused). */
  paused_at: string | null
  paused_seconds: number
  duration_seconds: number | null
  notes: string | null
  exercise_names: string[]
  completed_sets: number
  volume: Decimal
  volume_unit: WeightUnit
}

export interface WorkoutDetail extends WorkoutSummary {
  created_at: string
  updated_at: string
  default_rest_seconds: number
  exercises: WorkoutExercise[]
}

export interface NewPersonalRecord {
  exercise_id: number
  workout_set_id: number
  record_type: 'max_weight' | 'max_reps_at_weight' | 'estimated_1rm' | 'max_set_volume'
  value: Decimal
  weight_unit: WeightUnit | null
  achieved_at: string
}

export interface WorkoutFinishResult extends WorkoutDetail {
  new_personal_records: NewPersonalRecord[]
}

export interface ExerciseHistoryEntry {
  session_id: number
  session_name: string
  date: string
  sets: WorkoutSet[]
  volume: Decimal
  volume_unit: WeightUnit
}

// ---- Requests ----

export interface StartWorkoutBody {
  template_id?: number
  name?: string
  client_id?: string
  started_at?: string
}

export interface SetChanges {
  set_type?: SetType
  weight?: number | null
  weight_unit?: WeightUnit | null
  reps?: number | null
  duration_seconds?: number | null
  distance_m?: number | null
  rir?: number | null
  rpe?: number | null
  notes?: string | null
  is_completed?: boolean
}

export interface ExerciseChanges {
  target_sets?: number | null
  rep_min?: number | null
  rep_max?: number | null
  rest_seconds?: number | null
  superset_group?: number | null
  notes?: string | null
  position?: number
}

export interface WorkoutChanges {
  name?: string
  notes?: string | null
  started_at?: string
  ended_at?: string
  status?: 'in_progress' | 'paused'
}

export interface WorkoutFilters {
  status?: WorkoutStatus
  date_from?: string
  date_to?: string
  exercise_id?: number
  template_id?: number
  q?: string
  limit?: number
  offset?: number
}

// ---- Templates (owned by the program builder; shapes from docs/api-contracts.md) ----

export interface TemplateExercise {
  id: number
  exercise_id: number
  exercise_name: string
  position: number
  target_sets: number
  rep_min: number | null
  rep_max: number | null
  rest_seconds: number | null
  superset_group: number | null
  notes: string | null
}

export interface WorkoutTemplate {
  id: number
  name: string
  program_id: number | null
  program_name: string | null
  program_version_id: number | null
  day_of_week: number | null
  position: number
  notes: string | null
  exercises: TemplateExercise[]
}

export interface NextWorkout {
  template: WorkoutTemplate | null
  reason: 'scheduled_today' | 'next_in_rotation' | 'rest_day' | 'no_active_program'
}
