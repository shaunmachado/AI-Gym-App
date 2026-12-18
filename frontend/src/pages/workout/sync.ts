/**
 * Optimistic, offline-tolerant editing of one workout.
 *
 * Every change is applied to the local copy at once (so the UI never waits), saved to
 * localStorage together with a queue of pending API calls, and sent in order. When the
 * network is down the queue waits and retries (on the `online` event and on a timer), so
 * a refresh or a crash restores both the screen and the unsent edits.
 *
 * Objects created while offline get negative temporary ids. When the server answers a
 * create call, the temporary id is mapped to the real one; queued calls resolve ids
 * through that map when they are sent.
 *
 * Conflicts: if the server rejects a change (4xx), the change is dropped and the
 * workout is reloaded from the server, which wins.
 */
import { ApiError } from '../../services/api'
import type { WorkoutsApi } from '../../services/workouts'
import type { WeightUnit } from '../../types/api'
import type { ExerciseSummary } from '../../types/exercise'
import type {
  ExerciseChanges,
  SetChanges,
  StartWorkoutBody,
  WorkoutChanges,
  WorkoutDetail,
  WorkoutExercise,
  WorkoutFinishResult,
  WorkoutSet,
  WorkoutTemplate,
} from '../../types/workout'

export type SyncApi = Pick<
  WorkoutsApi,
  | 'start'
  | 'active'
  | 'get'
  | 'update'
  | 'remove'
  | 'finish'
  | 'addExercise'
  | 'reorder'
  | 'updateExercise'
  | 'replaceExercise'
  | 'removeExercise'
  | 'addSet'
  | 'updateSet'
  | 'removeSet'
>

interface Seed {
  tempId: number
  setTempIds: number[]
}

export type Op =
  | { kind: 'start'; tempId: number; body: StartWorkoutBody; seeds: Seed[] }
  | { kind: 'updateWorkout'; workoutId: number; changes: WorkoutChanges }
  | { kind: 'addExercise'; tempId: number; workoutId: number; body: { exercise_id: number } & ExerciseChanges }
  | { kind: 'updateExercise'; id: number; changes: ExerciseChanges }
  | { kind: 'replaceExercise'; id: number; exerciseId: number }
  | { kind: 'removeExercise'; id: number }
  | { kind: 'reorder'; workoutId: number; ids: number[] }
  | { kind: 'addSet'; tempId: number; workoutExerciseId: number; body: SetChanges }
  | { kind: 'updateSet'; id: number; changes: SetChanges }
  | { kind: 'removeSet'; id: number }

interface Persisted {
  userId: number
  workout: WorkoutDetail | null
  queue: Op[]
  idMap: Record<string, number>
  nextTempId: number
}

export interface SyncSnapshot {
  workout: WorkoutDetail | null
  /** Changes saved on this device but not yet on the server. */
  pending: number
  syncing: boolean
  /** The last attempt failed for network reasons; changes will be retried. */
  offline: boolean
  /** Message about a change the server rejected (it was undone). */
  error: string | null
  /** False until either a local copy or the server's answer is available. */
  ready: boolean
}

export const ACTIVE_WORKOUT_KEY = 'aigym.activeWorkout.v1'
const RETRY_MS = [2000, 5000, 10000, 30000]

/** Network failures and server-side hiccups are retried; other errors are final. */
export function isRetryable(error: unknown): boolean {
  if (!(error instanceof ApiError)) return true
  return error.status === 401 || error.status === 408 || error.status === 429 || error.status >= 500
}

/** A UUID v4, also outside secure contexts (e.g. a phone on the LAN) where randomUUID is missing. */
export function newClientId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

const toDecimal = (value: number | null | undefined) =>
  value === null || value === undefined ? null : String(value)

/** Apply API-style set changes (numbers) to a local set (decimal strings). */
export function applySetChanges(set: WorkoutSet, changes: SetChanges, now = new Date()): void {
  if (changes.set_type) set.set_type = changes.set_type
  if ('weight' in changes) set.weight = toDecimal(changes.weight)
  if ('weight_unit' in changes) set.weight_unit = changes.weight_unit ?? null
  if ('reps' in changes) set.reps = changes.reps ?? null
  if ('duration_seconds' in changes) set.duration_seconds = changes.duration_seconds ?? null
  if ('distance_m' in changes) set.distance_m = toDecimal(changes.distance_m)
  if ('rir' in changes) set.rir = toDecimal(changes.rir)
  if ('rpe' in changes) set.rpe = toDecimal(changes.rpe)
  if ('notes' in changes) set.notes = changes.notes ?? null
  if (changes.is_completed !== undefined && changes.is_completed !== set.is_completed) {
    set.is_completed = changes.is_completed
    set.completed_at = changes.is_completed ? now.toISOString() : null
  }
}

const num = (value: string | null) => (value === null ? null : Number(value))

/** Values a new set starts with: the previous set of the exercise, else the previous workout. */
export function defaultsForNewSet(exercise: WorkoutExercise, unit: WeightUnit): SetChanges {
  const last = exercise.sets[exercise.sets.length - 1]
  if (last && (last.weight !== null || last.reps !== null || last.duration_seconds !== null)) {
    return {
      weight: num(last.weight),
      weight_unit: last.weight_unit ?? unit,
      reps: last.reps,
      duration_seconds: last.duration_seconds,
      distance_m: num(last.distance_m),
    }
  }
  const previous = exercise.previous?.sets
  if (previous?.length) {
    const source = previous[Math.min(exercise.sets.length, previous.length - 1)]
    return {
      weight: num(source.weight),
      weight_unit: source.weight_unit ?? unit,
      reps: source.reps,
      duration_seconds: source.duration_seconds,
      distance_m: num(source.distance_m),
    }
  }
  return { weight_unit: unit }
}

function emptySet(id: number, position: number, unit: WeightUnit): WorkoutSet {
  return {
    id,
    position,
    set_type: 'working',
    weight: null,
    weight_unit: unit,
    reps: null,
    duration_seconds: null,
    distance_m: null,
    rir: null,
    rpe: null,
    is_completed: false,
    completed_at: null,
    notes: null,
  }
}

function renumber<T extends { position: number }>(items: T[]): void {
  items.forEach((item, index) => (item.position = index))
}

function sameKind(a: Op, b: Op): boolean {
  if (a.kind === 'updateSet' && b.kind === 'updateSet') return a.id === b.id
  if (a.kind === 'updateExercise' && b.kind === 'updateExercise') return a.id === b.id
  return false
}

export class WorkoutSync {
  private readonly api: SyncApi
  private readonly storage: Storage | null
  private readonly key: string
  private state: Persisted
  private snapshot: SyncSnapshot
  private listeners = new Set<() => void>()
  private flushing: Promise<void> | null = null
  private inflight: Op | null = null
  private offline = false
  private error: string | null = null
  private ready: boolean
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private retryCount = 0

  constructor(api: SyncApi, options: { userId: number; storage?: Storage | null; key?: string }) {
    this.api = api
    this.storage = options.storage === undefined ? globalThis.localStorage ?? null : options.storage
    this.key = options.key ?? ACTIVE_WORKOUT_KEY
    this.state = this.load(options.userId)
    this.ready = this.state.workout !== null
    this.snapshot = this.buildSnapshot()
  }

  // ---------- store plumbing ----------

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): SyncSnapshot => this.snapshot

  get workout(): WorkoutDetail | null {
    return this.state.workout
  }

  private buildSnapshot(): SyncSnapshot {
    return {
      workout: this.state.workout,
      pending: this.state.queue.length,
      syncing: this.flushing !== null,
      offline: this.offline,
      error: this.error,
      ready: this.ready,
    }
  }

  private emit() {
    this.snapshot = this.buildSnapshot()
    this.listeners.forEach((listener) => listener())
  }

  private load(userId: number): Persisted {
    const empty: Persisted = { userId, workout: null, queue: [], idMap: {}, nextTempId: -1 }
    try {
      const raw = this.storage?.getItem(this.key)
      if (!raw) return empty
      const parsed = JSON.parse(raw) as Persisted
      return parsed.userId === userId ? parsed : empty
    } catch {
      return empty
    }
  }

  private persist() {
    try {
      if (this.state.workout === null && this.state.queue.length === 0) this.storage?.removeItem(this.key)
      else this.storage?.setItem(this.key, JSON.stringify(this.state))
    } catch {
      /* storage full or unavailable: the API calls still go out */
    }
  }

  private commit() {
    this.persist()
    this.emit()
  }

  private tempId(): number {
    const id = this.state.nextTempId
    this.state.nextTempId -= 1
    return id
  }

  private resolve(id: number): number {
    return id < 0 ? (this.state.idMap[String(id)] ?? id) : id
  }

  private mutate(change: (workout: WorkoutDetail) => void) {
    if (!this.state.workout) return
    const copy = structuredClone(this.state.workout)
    change(copy)
    this.state.workout = copy
  }

  private findExercise(workout: WorkoutDetail, id: number): WorkoutExercise | undefined {
    return workout.exercises.find((e) => e.id === id)
  }

  private findSet(workout: WorkoutDetail, id: number): [WorkoutExercise, WorkoutSet] | undefined {
    for (const exercise of workout.exercises) {
      const set = exercise.sets.find((s) => s.id === id)
      if (set) return [exercise, set]
    }
    return undefined
  }

  private enqueue(op: Op) {
    const last = this.state.queue[this.state.queue.length - 1]
    if (last && last !== this.inflight && sameKind(last, op) && 'changes' in last && 'changes' in op) {
      Object.assign(last.changes, op.changes)
    } else {
      this.state.queue.push(op)
    }
    this.commit()
    void this.flush()
  }

  // ---------- loading ----------

  /** Replace the local copy with the server's (used when nothing is pending). */
  setWorkout(workout: WorkoutDetail | null) {
    this.state.workout = workout
    this.ready = true
    this.commit()
  }

  /** Forget the local copy and any unsent changes. */
  clear() {
    this.state = { ...this.state, workout: null, queue: [], idMap: {} }
    this.error = null
    this.commit()
  }

  /**
   * Bring the local copy up to date: send pending changes first; with nothing pending,
   * take the server's active workout. Offline, keep the local copy.
   */
  async refreshActive(): Promise<void> {
    if (this.state.queue.length) {
      this.ready = true
      this.emit()
      await this.flush()
      return
    }
    try {
      this.setWorkout(await this.api.active())
      this.offline = false
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) this.setWorkout(null)
      else {
        this.offline = isRetryable(error)
        this.ready = true
        this.emit()
      }
    }
  }

  /** After a rejected change: take the server's copy (or its active workout if ours never existed there). */
  private async reload() {
    const workout = this.state.workout
    try {
      this.state.workout = workout && workout.id > 0 ? await this.api.get(workout.id) : await this.api.active()
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) this.state.workout = null
    }
  }

  // ---------- sending ----------

  /** Send queued changes in order. Resolves when the queue is empty or the network is down. */
  flush(): Promise<void> {
    if (this.flushing) return this.flushing
    if (!this.state.queue.length) return Promise.resolve()
    if (this.retryTimer) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    this.flushing = this.runQueue().finally(() => {
      this.flushing = null
      this.inflight = null
      this.emit()
    })
    this.emit()
    return this.flushing
  }

  private async runQueue() {
    let rejected = false
    while (this.state.queue.length) {
      const op = this.state.queue[0]
      this.inflight = op
      try {
        await this.send(op)
        this.offline = false
        this.retryCount = 0
      } catch (error) {
        if (isRetryable(error)) {
          this.offline = true
          this.scheduleRetry()
          return
        }
        rejected = true
        this.error =
          error instanceof ApiError ? `A change was not saved: ${error.message}` : 'A change was not saved'
      }
      this.state.queue.shift()
      this.inflight = null
      this.persist()
    }
    if (rejected) await this.reload()
    this.commit()
  }

  private scheduleRetry() {
    const delay = RETRY_MS[Math.min(this.retryCount, RETRY_MS.length - 1)]
    this.retryCount += 1
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      void this.flush()
    }, delay)
  }

  private remap(tempId: number, realId: number) {
    this.state.idMap[String(tempId)] = realId
    this.mutate((workout) => {
      if (workout.id === tempId) workout.id = realId
      for (const exercise of workout.exercises) {
        if (exercise.id === tempId) exercise.id = realId
        for (const set of exercise.sets) if (set.id === tempId) set.id = realId
      }
    })
  }

  private async send(op: Op): Promise<void> {
    const r = (id: number) => this.resolve(id)
    const unresolved = (...ids: number[]) => ids.some((id) => r(id) < 0)

    switch (op.kind) {
      case 'start': {
        const server = await this.api.start(op.body)
        this.remap(op.tempId, server.id)
        op.seeds.forEach((seed, i) => {
          const exercise = server.exercises[i]
          if (!exercise) return
          this.remap(seed.tempId, exercise.id)
          seed.setTempIds.forEach((setTempId, j) => {
            if (exercise.sets[j]) this.remap(setTempId, exercise.sets[j].id)
          })
        })
        this.mutate((workout) => {
          Object.assign(workout, {
            client_id: server.client_id,
            created_at: server.created_at,
            updated_at: server.updated_at,
            default_rest_seconds: server.default_rest_seconds,
            template_id: server.template_id,
            program_version_id: server.program_version_id,
          })
          for (const exercise of workout.exercises) {
            const match = server.exercises.find((e) => e.id === exercise.id)
            if (match) exercise.previous = match.previous
          }
        })
        return
      }
      case 'updateWorkout': {
        if (unresolved(op.workoutId)) return
        const server = await this.api.update(r(op.workoutId), op.changes)
        this.mutate((workout) => {
          workout.status = server.status
          workout.paused_at = server.paused_at
          workout.paused_seconds = server.paused_seconds
          workout.started_at = server.started_at
          workout.ended_at = server.ended_at
          workout.duration_seconds = server.duration_seconds
        })
        return
      }
      case 'addExercise': {
        if (unresolved(op.workoutId)) return
        const server = await this.api.addExercise(r(op.workoutId), op.body)
        this.remap(op.tempId, server.id)
        this.mutate((workout) => {
          const local = this.findExercise(workout, server.id)
          if (!local) return
          local.previous = server.previous
          local.exercise_name = server.exercise_name
          local.tracking_method = server.tracking_method
          // Sets the server created come first; sets added locally meanwhile follow.
          local.sets = [...server.sets, ...local.sets]
          renumber(local.sets)
        })
        return
      }
      case 'updateExercise':
        if (unresolved(op.id)) return
        await this.api.updateExercise(r(op.id), op.changes)
        return
      case 'replaceExercise': {
        if (unresolved(op.id)) return
        const server = await this.api.replaceExercise(r(op.id), op.exerciseId)
        this.mutate((workout) => {
          const local = this.findExercise(workout, server.id)
          if (local) local.previous = server.previous
        })
        return
      }
      case 'removeExercise':
        if (unresolved(op.id)) return
        await this.api.removeExercise(r(op.id))
        return
      case 'reorder': {
        if (unresolved(op.workoutId)) return
        const ids = op.ids.map(r).filter((id) => id > 0)
        await this.api.reorder(r(op.workoutId), ids)
        return
      }
      case 'addSet': {
        if (unresolved(op.workoutExerciseId)) return
        const server = await this.api.addSet(r(op.workoutExerciseId), op.body)
        this.remap(op.tempId, server.id)
        return
      }
      case 'updateSet':
        if (unresolved(op.id)) return
        await this.api.updateSet(r(op.id), op.changes)
        return
      case 'removeSet':
        if (unresolved(op.id)) return
        await this.api.removeSet(r(op.id))
        return
    }
  }

  // ---------- starting ----------

  /**
   * Start a workout. Online this waits for the server. If the network is down, a local
   * workout is created and the start is queued; its `client_id` makes the retry safe.
   */
  async start(body: Omit<StartWorkoutBody, 'client_id'>, template: WorkoutTemplate | null, unit: WeightUnit) {
    const request: StartWorkoutBody = { ...body, client_id: newClientId() }
    this.state = { ...this.state, queue: [], idMap: {} }
    this.error = null
    try {
      this.setWorkout(await this.api.start(request))
    } catch (error) {
      if (!isRetryable(error)) {
        if (error instanceof ApiError && error.status === 409) {
          // Another workout is already active: show that one.
          this.setWorkout(await this.api.active())
          return
        }
        throw error
      }
      this.startOffline(request, template, unit)
    }
  }

  private startOffline(body: StartWorkoutBody, template: WorkoutTemplate | null, unit: WeightUnit) {
    const now = new Date().toISOString()
    const workoutId = this.tempId()
    const seeds: Seed[] = []
    const exercises: WorkoutExercise[] = (template?.exercises ?? []).map((planned, position) => {
      const id = this.tempId()
      const sets = Array.from({ length: planned.target_sets || 1 }, (_, i) => emptySet(this.tempId(), i, unit))
      seeds.push({ tempId: id, setTempIds: sets.map((s) => s.id) })
      return {
        id,
        exercise_id: planned.exercise_id,
        exercise_name: planned.exercise_name,
        tracking_method: 'weight_reps',
        template_exercise_id: planned.id,
        position,
        target_sets: planned.target_sets,
        rep_min: planned.rep_min,
        rep_max: planned.rep_max,
        rest_seconds: planned.rest_seconds,
        superset_group: planned.superset_group,
        notes: planned.notes,
        sets,
        previous: null,
      }
    })
    this.state.workout = {
      id: workoutId,
      client_id: body.client_id!,
      template_id: template?.id ?? null,
      program_version_id: template?.program_version_id ?? null,
      name: body.name ?? template?.name ?? 'Workout',
      status: 'in_progress',
      started_at: body.started_at ?? now,
      ended_at: null,
      paused_at: null,
      paused_seconds: 0,
      duration_seconds: null,
      notes: null,
      exercise_names: exercises.map((e) => e.exercise_name),
      completed_sets: 0,
      volume: '0',
      volume_unit: unit,
      created_at: now,
      updated_at: now,
      default_rest_seconds: 120,
      exercises,
    }
    this.ready = true
    this.offline = true
    this.state.queue = []
    this.enqueue({ kind: 'start', tempId: workoutId, body, seeds })
  }

  // ---------- editing ----------

  updateWorkout(changes: WorkoutChanges) {
    const workout = this.state.workout
    if (!workout) return
    const now = new Date()
    this.mutate((w) => {
      if (changes.name !== undefined) w.name = changes.name
      if (changes.notes !== undefined) w.notes = changes.notes
      if (changes.started_at !== undefined) w.started_at = changes.started_at
      if (changes.ended_at !== undefined) w.ended_at = changes.ended_at
      if (changes.status === 'paused' && w.status === 'in_progress') {
        w.status = 'paused'
        w.paused_at = now.toISOString()
      } else if (changes.status === 'in_progress' && w.status === 'paused') {
        const pausedFor = w.paused_at ? Math.max(0, Math.round((now.getTime() - Date.parse(w.paused_at)) / 1000)) : 0
        w.paused_seconds += pausedFor
        w.paused_at = null
        w.status = 'in_progress'
      }
    })
    this.enqueue({ kind: 'updateWorkout', workoutId: workout.id, changes })
  }

  addExercise(exercise: Pick<ExerciseSummary, 'id' | 'name' | 'tracking_method'>, targets: ExerciseChanges = {}) {
    const workout = this.state.workout
    if (!workout) return
    const id = this.tempId()
    this.mutate((w) => {
      w.exercises.push({
        id,
        exercise_id: exercise.id,
        exercise_name: exercise.name,
        tracking_method: exercise.tracking_method,
        template_exercise_id: null,
        position: w.exercises.length,
        target_sets: targets.target_sets ?? null,
        rep_min: targets.rep_min ?? null,
        rep_max: targets.rep_max ?? null,
        rest_seconds: targets.rest_seconds ?? null,
        superset_group: null,
        notes: null,
        sets: [],
        previous: null,
      })
    })
    this.enqueue({ kind: 'addExercise', tempId: id, workoutId: workout.id, body: { exercise_id: exercise.id, ...targets } })
    return id
  }

  updateExercise(id: number, changes: Omit<ExerciseChanges, 'position'>) {
    this.mutate((w) => {
      const exercise = this.findExercise(w, id)
      if (exercise) Object.assign(exercise, changes)
    })
    this.enqueue({ kind: 'updateExercise', id, changes })
  }

  moveExercise(id: number, offset: -1 | 1) {
    const workout = this.state.workout
    if (!workout) return
    const ids = workout.exercises.map((e) => e.id)
    const from = ids.indexOf(id)
    const to = from + offset
    if (from < 0 || to < 0 || to >= ids.length) return
    ;[ids[from], ids[to]] = [ids[to], ids[from]]
    this.mutate((w) => {
      w.exercises.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
      renumber(w.exercises)
    })
    this.enqueue({ kind: 'reorder', workoutId: workout.id, ids })
  }

  replaceExercise(id: number, exercise: Pick<ExerciseSummary, 'id' | 'name' | 'tracking_method'>) {
    const current = this.state.workout && this.findExercise(this.state.workout, id)
    if (!current || current.sets.some((s) => s.is_completed)) return false
    this.mutate((w) => {
      const local = this.findExercise(w, id)!
      local.exercise_id = exercise.id
      local.exercise_name = exercise.name
      local.tracking_method = exercise.tracking_method
      local.previous = null
      for (const set of local.sets) {
        Object.assign(set, { weight: null, reps: null, duration_seconds: null, distance_m: null, rir: null, rpe: null })
      }
    })
    this.enqueue({ kind: 'replaceExercise', id, exerciseId: exercise.id })
    return true
  }

  removeExercise(id: number) {
    this.mutate((w) => {
      w.exercises = w.exercises.filter((e) => e.id !== id)
      renumber(w.exercises)
    })
    this.enqueue({ kind: 'removeExercise', id })
  }

  addSet(workoutExerciseId: number, overrides: SetChanges = {}) {
    const workout = this.state.workout
    const exercise = workout && this.findExercise(workout, workoutExerciseId)
    if (!workout || !exercise) return
    const body: SetChanges = {
      set_type: 'working',
      ...defaultsForNewSet(exercise, workout.volume_unit),
      ...overrides,
    }
    const id = this.tempId()
    this.mutate((w) => {
      const local = this.findExercise(w, workoutExerciseId)!
      const set = emptySet(id, local.sets.length, workout.volume_unit)
      applySetChanges(set, body)
      local.sets.push(set)
    })
    this.enqueue({ kind: 'addSet', tempId: id, workoutExerciseId, body })
    return id
  }

  updateSet(id: number, changes: SetChanges) {
    this.mutate((w) => {
      const found = this.findSet(w, id)
      if (found) applySetChanges(found[1], changes)
    })
    this.enqueue({ kind: 'updateSet', id, changes })
  }

  removeSet(id: number) {
    this.mutate((w) => {
      const found = this.findSet(w, id)
      if (!found) return
      found[0].sets = found[0].sets.filter((s) => s.id !== id)
      renumber(found[0].sets)
    })
    this.enqueue({ kind: 'removeSet', id })
  }

  dismissError() {
    this.error = null
    this.emit()
  }

  // ---------- finishing ----------

  /** Send everything, then finish. Throws if changes are still waiting for the network. */
  async finish(): Promise<WorkoutFinishResult> {
    await this.flush()
    const workout = this.state.workout
    if (!workout) throw new Error('No active workout')
    if (this.state.queue.length || workout.id < 0) {
      throw new Error("You're offline. Your sets are saved on this device; finish when you're back online.")
    }
    const result = await this.api.finish(workout.id)
    this.clear()
    return result
  }

  /** Delete the workout (and any unsent changes for it). */
  async discard(): Promise<void> {
    const workout = this.state.workout
    if (workout && workout.id > 0) {
      try {
        await this.api.remove(workout.id)
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 404)) throw error
      }
    }
    this.clear()
  }
}

const instances = new Map<number, WorkoutSync>()

/** The shared sync object for the signed-in user's active workout (persisted in localStorage). */
export function activeWorkoutSync(userId: number, api: SyncApi): WorkoutSync {
  let sync = instances.get(userId)
  if (!sync) {
    sync = new WorkoutSync(api, { userId })
    instances.set(userId, sync)
    if (typeof window !== 'undefined') window.addEventListener('online', () => void sync!.flush())
  }
  return sync
}
