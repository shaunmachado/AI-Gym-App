import type {
  Exercise,
  ExerciseFilters,
  ExerciseInput,
  ExercisePreference,
  ExercisePreferenceInput,
  ExerciseSummary,
  ExerciseUpdate,
  MuscleGroup,
  Page,
} from '../types/exercise'
import { request } from './api'
import { toQuery } from './query'

export const exercisesApi = {
  list: (filters: ExerciseFilters = {}) => request<Page<ExerciseSummary>>(`/exercises${toQuery(filters)}`),
  get: (id: number) => request<Exercise>(`/exercises/${id}`),
  muscleGroups: () => request<MuscleGroup[]>('/muscle-groups'),
  create: (body: ExerciseInput) => request<Exercise>('/exercises', { method: 'POST', body: JSON.stringify(body) }),
  update: (id: number, body: ExerciseUpdate) =>
    request<Exercise>(`/exercises/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  setArchived: (id: number, archived: boolean) =>
    request<Exercise>(`/exercises/${id}`, { method: 'PATCH', body: JSON.stringify({ is_archived: archived }) }),
  getPreference: (id: number) => request<ExercisePreference>(`/exercises/${id}/preference`),
  setPreference: (id: number, body: ExercisePreferenceInput) =>
    request<ExercisePreference>(`/exercises/${id}/preference`, { method: 'PUT', body: JSON.stringify(body) }),
  listPreferences: () => request<ExercisePreference[]>('/exercise-preferences'),
}

/** Human-readable label for an enum value such as "horizontal_push". */
export function labelize(value: string): string {
  return value.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}
