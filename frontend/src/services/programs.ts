import type {
  NextWorkout,
  Program,
  ProgramChanges,
  ProgramInput,
  ProgramSummary,
  ProgramVersion,
  Template,
  TemplateChanges,
  TemplateExerciseChanges,
  TemplateExerciseInput,
  TemplateInput,
} from '../types/program'
import { request } from './api'
import { toQuery } from './query'

const send = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
})

/**
 * Program builder API. Changing a day of a program that has already been trained creates a
 * new program version, so template and template-exercise ids can change: always use the
 * ids from the latest response (or reload the program) after a change.
 */
export const programsApi = {
  list: (includeArchived = false) =>
    request<ProgramSummary[]>(`/programs${toQuery({ include_archived: includeArchived || undefined })}`),
  get: (id: number) => request<Program>(`/programs/${id}`),
  create: (input: ProgramInput) => request<Program>('/programs', send('POST', input)),
  update: (id: number, changes: ProgramChanges) => request<Program>(`/programs/${id}`, send('PATCH', changes)),
  archive: (id: number) => request<void>(`/programs/${id}`, send('DELETE')),
  restore: (id: number) => request<Program>(`/programs/${id}/restore`, send('POST')),
  activate: (id: number) => request<Program>(`/programs/${id}/activate`, send('POST')),
  duplicate: (id: number) => request<Program>(`/programs/${id}/duplicate`, send('POST')),
  versions: (id: number) => request<ProgramVersion[]>(`/programs/${id}/versions`),
  nextWorkout: (today?: string) => request<NextWorkout>(`/programs/active/next-workout${toQuery({ today })}`),
}

export const templatesApi = {
  list: (programId?: number) => request<Template[]>(`/templates${toQuery({ program_id: programId })}`),
  get: (id: number) => request<Template>(`/templates/${id}`),
  create: (input: TemplateInput) => request<Template>('/templates', send('POST', input)),
  update: (id: number, changes: TemplateChanges) => request<Template>(`/templates/${id}`, send('PATCH', changes)),
  remove: (id: number) => request<void>(`/templates/${id}`, send('DELETE')),
  duplicate: (id: number) => request<Template>(`/templates/${id}/duplicate`, send('POST')),
  addExercise: (id: number, input: TemplateExerciseInput) =>
    request<Template>(`/templates/${id}/exercises`, send('POST', input)),
  updateExercise: (id: number, templateExerciseId: number, changes: TemplateExerciseChanges) =>
    request<Template>(`/templates/${id}/exercises/${templateExerciseId}`, send('PATCH', changes)),
  removeExercise: (id: number, templateExerciseId: number) =>
    request<Template>(`/templates/${id}/exercises/${templateExerciseId}`, send('DELETE')),
  reorderExercises: (id: number, templateExerciseIds: number[]) =>
    request<Template>(`/templates/${id}/exercise-order`, send('PUT', { template_exercise_ids: templateExerciseIds })),
}

export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const

/** "Monday" for 1 ... "Sunday" for 7. */
export function weekdayName(day: number | null): string | null {
  return day && day >= 1 && day <= 7 ? WEEKDAYS[day - 1] : null
}

/** Move the item at `from` to index `to`, returning a new array. */
export function moveItem<T>(items: readonly T[], from: number, to: number): T[] {
  const result = [...items]
  if (from < 0 || from >= result.length || to < 0 || to >= result.length) return result
  const [item] = result.splice(from, 1)
  result.splice(to, 0, item)
  return result
}

/** "8-12" style rep range text. */
export function repRange(min: number | null, max: number | null): string {
  if (min && max) return min === max ? `${min}` : `${min}-${max}`
  return String(min ?? max ?? '')
}
