import type { LengthUnit, WeightUnit } from './api'
import type { TrackingMethod } from './exercise'

/** Time filter accepted by every analytics endpoint. */
export type TimeRange = '7d' | '30d' | '90d' | '6m' | '1y' | 'all'

export type RecordType = 'max_weight' | 'max_reps_at_weight' | 'estimated_1rm' | 'max_set_volume'

export interface PersonalRecord {
  id: number
  exercise_id: number
  exercise_name: string
  record_type: RecordType
  /** Weight or volume in `unit`; reps for max_reps_at_weight. */
  value: number
  /** The user's weight unit, used by `value` and `weight`. */
  unit: WeightUnit
  weight: number | null
  reps: number | null
  is_estimate: boolean
  workout_set_id: number
  session_id: number
  achieved_at: string
}

export interface Dashboard {
  range: TimeRange
  unit: WeightUnit
  workouts: number
  total_volume: number
  total_sets: number
  current_streak_weeks: number
  workouts_per_week: { week_start: string; workouts: number }[]
  recent_records: PersonalRecord[]
  body_weight: { unit: WeightUnit; latest: number | null; measured_at: string | null; rolling_avg_7d: number | null }
}

export interface StrengthPoint {
  date: string
  session_id: number
  best_e1rm: number | null
  max_weight: number | null
  volume: number
  sets: number
  top_set_weight: number | null
  top_set_reps: number | null
}

export interface Strength {
  exercise_id: number
  exercise_name: string
  tracking_method: TrackingMethod
  range: TimeRange
  unit: WeightUnit
  e1rm_note: string
  points: StrengthPoint[]
  summary: {
    sessions: number
    best_e1rm: number | null
    max_weight: number | null
    total_volume: number
    improvement_pct: number | null
    improvement_basis: 'estimated_1rm' | 'max_weight' | null
    pr_count: number
    frequency_per_week: number
  }
}

export interface WeightAtReps {
  weight: number
  reps: number
  date: string
}

export interface ExerciseAnalytics {
  exercise_id: number
  exercise_name: string
  tracking_method: TrackingMethod
  range: TimeRange
  unit: WeightUnit
  sessions: number
  total_sets: number
  max_weight: WeightAtReps | null
  max_reps_at_weight: WeightAtReps[]
  best_e1rm: { value: number; weight: number; reps: number; date: string } | null
  e1rm_trend: { date: string; value: number }[]
  e1rm_note: string
  average_working_weight: number | null
  total_volume: number
  average_reps_per_set: number | null
  frequency_per_week: number
  improvement_pct: number | null
  improvement_basis: 'estimated_1rm' | 'max_weight' | null
}

export interface VolumeSeries {
  range: TimeRange
  unit: WeightUnit
  group_by: 'week'
  weeks: { week_start: string; volume: number; sets: number; workouts: number }[]
}

export interface MuscleGroupStat {
  slug: string
  name: string
  direct_sets: number
  indirect_sets: number
  weighted_sets: number
  weekly_direct_sets: number
  weekly_indirect_sets: number
  weekly_weighted_sets: number
  distribution_pct: number
  last_trained: string | null
  days_since_trained: number | null
}

export interface BalanceCheck {
  key: string
  label: string
  left_label: string
  left_sets: number
  right_label: string
  right_sets: number
  ratio: number | null
  healthy_min: number
  healthy_max: number
  status: 'balanced' | 'imbalanced' | 'insufficient_data'
  flagged: boolean
  explanation: string
}

export interface MuscleGroups {
  range: TimeRange
  weeks_in_range: number
  rule: string
  direct_set_weight: number
  indirect_set_weight: number
  muscles: MuscleGroupStat[]
  weekly: { week_start: string; muscles: Record<string, { direct: number; indirect: number; weighted: number }> }[]
  balance: BalanceCheck[]
}

export interface BodyWeightSeries {
  range: TimeRange
  unit: WeightUnit
  points: { measured_at: string; weight: number; rolling_avg_7d: number }[]
  latest: number | null
  change: number | null
}

export interface BodyMeasurement {
  id: number
  measured_at: string
  body_weight: number | null
  weight_unit: WeightUnit | null
  body_fat_pct: number | null
  waist: number | null
  chest: number | null
  arm: number | null
  thigh: number | null
  length_unit: LengthUnit | null
  custom: Record<string, number>
  notes: string | null
  created_at: string
}

export type BodyMeasurementInput = Partial<Omit<BodyMeasurement, 'id' | 'created_at'>>
