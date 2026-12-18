import type { Exercise, ExerciseFilters, ExerciseSummary, MuscleGroup, Page } from '../types/exercise'
import { request } from './api'
import { toQuery } from './query'

export const exercisesApi = {
  list: (filters: ExerciseFilters = {}) => request<Page<ExerciseSummary>>(`/exercises${toQuery(filters)}`),
  get: (id: number) => request<Exercise>(`/exercises/${id}`),
  muscleGroups: () => request<MuscleGroup[]>('/muscle-groups'),
}

/** Human-readable label for an enum value such as "horizontal_push". */
export function labelize(value: string): string {
  return value.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}
