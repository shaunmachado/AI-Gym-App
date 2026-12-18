// Program builder types. TemplateRead / NextWorkout are the cross-feature contract in docs/api-contracts.md.

export type ScheduleType = 'weekly' | 'rotating'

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

export interface Template {
  id: number
  name: string
  program_id: number | null
  program_name: string | null
  program_version_id: number | null
  /** ISO weekday: 1 = Monday ... 7 = Sunday. */
  day_of_week: number | null
  position: number
  notes: string | null
  exercises: TemplateExercise[]
}

export interface ProgramSummary {
  id: number
  name: string
  description: string | null
  schedule_type: ScheduleType
  is_active: boolean
  archived_at: string | null
  created_at: string
  updated_at: string
  current_version_number: number
  template_count: number
}

export interface Program extends ProgramSummary {
  current_version: {
    id: number
    version_number: number
    change_summary: string | null
    created_at: string
    templates: Template[]
  }
}

export interface ProgramVersion {
  id: number
  version_number: number
  change_summary: string | null
  created_at: string
  template_count: number
  is_current: boolean
  /** A workout followed this version, so the next change creates a new version. */
  is_used: boolean
}

export interface NextWorkout {
  template: Template | null
  reason: 'scheduled_today' | 'next_in_rotation' | 'rest_day' | 'no_active_program'
}

export interface TemplateExerciseInput {
  exercise_id: number
  target_sets?: number | null
  rep_min?: number | null
  rep_max?: number | null
  rest_seconds?: number | null
  superset_group?: number | null
  notes?: string | null
}

export type TemplateExerciseChanges = Partial<Omit<TemplateExerciseInput, 'exercise_id'>> & { exercise_id?: number }

export interface TemplateInput {
  name: string
  program_id?: number | null
  day_of_week?: number | null
  notes?: string | null
  exercises?: TemplateExerciseInput[]
}

export interface TemplateChanges {
  name?: string
  day_of_week?: number | null
  position?: number
  notes?: string | null
}

export interface ProgramInput {
  name: string
  description?: string | null
  schedule_type: ScheduleType
  templates?: Omit<TemplateInput, 'program_id'>[]
}

export type ProgramChanges = Partial<ProgramInput>
