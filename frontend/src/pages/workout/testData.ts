/** Test fixtures for the workout screens (used only by tests). */
import { vi } from 'vitest'
import type { WorkoutDetail, WorkoutExercise, WorkoutSet } from '../../types/workout'
import type { SyncApi } from './sync'

export function makeSet(id: number, position: number, extra: Partial<WorkoutSet> = {}): WorkoutSet {
  return {
    id,
    position,
    set_type: 'working',
    weight: null,
    weight_unit: 'lb',
    reps: null,
    duration_seconds: null,
    distance_m: null,
    rir: null,
    rpe: null,
    is_completed: false,
    completed_at: null,
    notes: null,
    ...extra,
  }
}

export function makeExercise(id: number, extra: Partial<WorkoutExercise> = {}): WorkoutExercise {
  return {
    id,
    exercise_id: 1,
    exercise_name: 'Barbell Bench Press',
    tracking_method: 'weight_reps',
    template_exercise_id: null,
    position: 0,
    target_sets: 2,
    rep_min: 5,
    rep_max: 8,
    rest_seconds: 180,
    superset_group: null,
    notes: null,
    sets: [makeSet(id * 10 + 1, 0), makeSet(id * 10 + 2, 1)],
    previous: {
      session_id: 90,
      session_name: 'Push A',
      date: '2026-12-14T17:00:00Z',
      sets: [
        { position: 0, set_type: 'working', weight: '185.00', weight_unit: 'lb', reps: 8, duration_seconds: null, distance_m: null, rir: null, rpe: null },
        { position: 1, set_type: 'working', weight: '185.00', weight_unit: 'lb', reps: 7, duration_seconds: null, distance_m: null, rir: null, rpe: null },
      ],
    },
    ...extra,
  }
}

export function makeWorkout(extra: Partial<WorkoutDetail> = {}): WorkoutDetail {
  return {
    id: 7,
    client_id: '00000000-0000-4000-8000-000000000007',
    template_id: null,
    program_version_id: null,
    name: 'Push A',
    status: 'in_progress',
    started_at: '2026-12-17T17:00:00Z',
    ended_at: null,
    paused_at: null,
    paused_seconds: 0,
    duration_seconds: null,
    notes: null,
    exercise_names: ['Barbell Bench Press'],
    completed_sets: 0,
    volume: '0.00',
    volume_unit: 'lb',
    created_at: '2026-12-17T17:00:00Z',
    updated_at: '2026-12-17T17:00:00Z',
    default_rest_seconds: 120,
    exercises: [makeExercise(3)],
    ...extra,
  }
}

/** An API double where every call succeeds with plausible data. */
export function fakeApi(): { [K in keyof SyncApi]: ReturnType<typeof vi.fn> } & SyncApi {
  let nextId = 1000
  const api = {
    start: vi.fn(async () => makeWorkout()),
    active: vi.fn(async () => makeWorkout()),
    get: vi.fn(async () => makeWorkout()),
    update: vi.fn(async () => makeWorkout()),
    remove: vi.fn(async () => undefined),
    finish: vi.fn(async () => ({ ...makeWorkout({ status: 'completed' }), new_personal_records: [] })),
    addExercise: vi.fn(async (_workoutId: number, body: { exercise_id: number }) =>
      makeExercise(nextId++, { exercise_id: body.exercise_id, previous: null, sets: [makeSet(nextId++, 0)] }),
    ),
    reorder: vi.fn(async () => makeWorkout()),
    updateExercise: vi.fn(async () => makeExercise(3)),
    replaceExercise: vi.fn(async (id: number) => makeExercise(id, { previous: null })),
    removeExercise: vi.fn(async () => undefined),
    addSet: vi.fn(async () => makeSet(nextId++, 0)),
    updateSet: vi.fn(async (id: number) => makeSet(id, 0)),
    removeSet: vi.fn(async () => undefined),
  }
  return api as unknown as { [K in keyof SyncApi]: ReturnType<typeof vi.fn> } & SyncApi
}

/** A Storage backed by a Map, so tests can inspect and reuse it. */
export function memoryStorage(): Storage {
  const data = new Map<string, string>()
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  }
}

export const networkDown = () => Promise.reject(new TypeError('Failed to fetch'))
