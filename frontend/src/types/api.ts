export type WeightUnit = 'kg' | 'lb'
export type LengthUnit = 'cm' | 'in'

export type FitnessGoal =
  | 'hypertrophy'
  | 'strength'
  | 'fat_loss'
  | 'recomposition'
  | 'endurance'
  | 'general_fitness'
  | 'athletic_performance'

export interface Profile {
  display_name: string | null
  date_of_birth: string | null
  height_cm: string | null
  current_weight_kg: string | null
  target_weight_kg: string | null
  body_fat_pct: string | null
  weight_unit: WeightUnit
  length_unit: LengthUnit
  training_experience: 'beginner' | 'intermediate' | 'advanced' | null
  available_equipment: string[]
  available_days: number[]
  limitations: string | null
  average_workout_minutes: number | null
}

export interface Goal {
  id: number
  goal: FitnessGoal
  is_primary: boolean
  started_at: string
  ended_at: string | null
}

export interface User {
  id: number
  email: string
  created_at: string
  profile: Profile
  goals: Goal[]
}

export interface TokenResponse {
  access_token: string
  token_type: 'bearer'
  expires_in: number
}
