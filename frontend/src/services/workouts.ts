import type {
  ExerciseChanges,
  ExerciseHistoryEntry,
  NextWorkout,
  Page,
  SetChanges,
  StartWorkoutBody,
  WorkoutChanges,
  WorkoutDetail,
  WorkoutExercise,
  WorkoutFilters,
  WorkoutFinishResult,
  WorkoutSet,
  WorkoutSummary,
  WorkoutTemplate,
} from '../types/workout'
import { request } from './api'
import { toQuery } from './query'

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
})

export const workoutsApi = {
  start: (body: StartWorkoutBody) => request<WorkoutDetail>('/workouts', json('POST', body)),
  list: (filters: WorkoutFilters = {}) => request<Page<WorkoutSummary>>(`/workouts${toQuery(filters)}`),
  active: () => request<WorkoutDetail>('/workouts/active'),
  get: (id: number) => request<WorkoutDetail>(`/workouts/${id}`),
  update: (id: number, changes: WorkoutChanges) => request<WorkoutDetail>(`/workouts/${id}`, json('PATCH', changes)),
  remove: (id: number) => request<void>(`/workouts/${id}`, { method: 'DELETE' }),
  finish: (id: number, body: { ended_at?: string; notes?: string } = {}) =>
    request<WorkoutFinishResult>(`/workouts/${id}/finish`, json('POST', body)),
  repeat: (id: number, body: { client_id?: string } = {}) =>
    request<WorkoutDetail>(`/workouts/${id}/repeat`, json('POST', body)),

  addExercise: (workoutId: number, body: { exercise_id: number } & ExerciseChanges) =>
    request<WorkoutExercise>(`/workouts/${workoutId}/exercises`, json('POST', body)),
  reorder: (workoutId: number, ids: number[]) =>
    request<WorkoutDetail>(`/workouts/${workoutId}/exercise-order`, json('PUT', { workout_exercise_ids: ids })),
  updateExercise: (id: number, changes: ExerciseChanges) =>
    request<WorkoutExercise>(`/workout-exercises/${id}`, json('PATCH', changes)),
  replaceExercise: (id: number, exerciseId: number) =>
    request<WorkoutExercise>(`/workout-exercises/${id}/replace`, json('POST', { exercise_id: exerciseId })),
  removeExercise: (id: number) => request<void>(`/workout-exercises/${id}`, { method: 'DELETE' }),

  addSet: (workoutExerciseId: number, body: SetChanges = {}) =>
    request<WorkoutSet>(`/workout-exercises/${workoutExerciseId}/sets`, json('POST', body)),
  updateSet: (id: number, changes: SetChanges) => request<WorkoutSet>(`/sets/${id}`, json('PATCH', changes)),
  removeSet: (id: number) => request<void>(`/sets/${id}`, { method: 'DELETE' }),

  exerciseHistory: (exerciseId: number, params: { limit?: number; offset?: number } = {}) =>
    request<Page<ExerciseHistoryEntry>>(`/exercises/${exerciseId}/history${toQuery(params)}`),
  /** All completed workouts with exercises and sets (the JSON export). */
  exportJson: () => request<WorkoutDetail[]>('/workouts/export?format=json'),

  // Provided by the program builder (see docs/api-contracts.md).
  templates: () => request<WorkoutTemplate[]>('/templates'),
  nextWorkout: () => request<NextWorkout>('/programs/active/next-workout'),
}

export type WorkoutsApi = typeof workoutsApi

const CSV_COLUMNS = ['date', 'workout', 'exercise', 'set_number', 'set_type', 'weight', 'unit', 'reps', 'rir', 'rpe', 'notes']

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

const plain = (value: string | null) => (value === null ? '' : String(Number(value)))

/**
 * CSV with the same columns as `GET /workouts/export?format=csv` (one row per completed set).
 * Built from the JSON export because the shared API client only returns JSON.
 */
export function workoutsToCsv(workouts: WorkoutDetail[]): string {
  const rows = [CSV_COLUMNS.join(',')]
  for (const workout of workouts) {
    for (const exercise of workout.exercises) {
      for (const set of exercise.sets) {
        if (!set.is_completed) continue
        rows.push(
          [
            workout.started_at,
            workout.name,
            exercise.exercise_name,
            set.position + 1,
            set.set_type,
            plain(set.weight),
            set.weight === null ? '' : set.weight_unit,
            set.reps,
            plain(set.rir),
            plain(set.rpe),
            set.notes,
          ]
            .map(csvCell)
            .join(','),
        )
      }
    }
  }
  return rows.join('\n') + '\n'
}

/** Save text as a file through a temporary link. */
export function downloadText(filename: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
