import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../services/api'
import type { WorkoutTemplate } from '../../types/workout'
import { ACTIVE_WORKOUT_KEY, WorkoutSync } from './sync'
import { fakeApi, makeExercise, makeSet, makeWorkout, memoryStorage, networkDown } from './testData'

function setup(workout = makeWorkout()) {
  const api = fakeApi()
  const storage = memoryStorage()
  const sync = new WorkoutSync(api, { userId: 1, storage })
  sync.setWorkout(workout)
  return { api, storage, sync }
}

const sets = (sync: WorkoutSync) => sync.workout!.exercises[0].sets

describe('WorkoutSync optimistic updates', () => {
  it('applies a set change locally at once, saves it on the device and sends it', async () => {
    const { api, storage, sync } = setup()
    sync.updateSet(31, { weight: 190, weight_unit: 'lb', reps: 7, is_completed: true })

    expect(sets(sync)[0]).toMatchObject({ weight: '190', reps: 7, is_completed: true })
    expect(sets(sync)[0].completed_at).not.toBeNull()
    expect(JSON.parse(storage.getItem(ACTIVE_WORKOUT_KEY)!).workout.exercises[0].sets[0].reps).toBe(7)

    await sync.flush()
    expect(api.updateSet).toHaveBeenCalledWith(31, { weight: 190, weight_unit: 'lb', reps: 7, is_completed: true })
    expect(sync.getSnapshot().pending).toBe(0)
  })

  it('merges edits of the same set made while offline into one request', async () => {
    const { api, sync } = setup()
    api.updateSet.mockImplementation(networkDown)
    for (const changes of [{ weight: 100 }, { reps: 5 }, { reps: 6 }]) {
      sync.updateSet(31, changes)
      await sync.flush() // each attempt fails: the edit waits in the queue
    }
    expect(sync.getSnapshot().pending).toBe(1)
    api.updateSet.mockReset()
    await sync.flush()
    expect(api.updateSet).toHaveBeenCalledTimes(1)
    expect(api.updateSet).toHaveBeenCalledWith(31, { weight: 100, reps: 6 })
  })

  it('tracks pause and resume locally', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date('2026-12-17T17:30:00Z'))
      const { sync } = setup()
      sync.updateWorkout({ status: 'paused' })
      expect(sync.workout).toMatchObject({ status: 'paused', paused_at: '2026-12-17T17:30:00.000Z' })
      vi.setSystemTime(new Date('2026-12-17T17:35:00Z'))
      sync.updateWorkout({ status: 'in_progress' })
      expect(sync.workout).toMatchObject({ status: 'in_progress', paused_at: null, paused_seconds: 300 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('adds a set copying the previous set of the exercise', async () => {
    const { api, sync } = setup()
    sync.updateSet(31, { weight: 190, weight_unit: 'lb', reps: 7 })
    sync.updateSet(32, { weight: 195, weight_unit: 'lb', reps: 6 })
    sync.addSet(3)
    expect(sets(sync)[2]).toMatchObject({ weight: '195', reps: 6, position: 2, is_completed: false })
    await sync.flush()
    expect(api.addSet).toHaveBeenCalledWith(3, expect.objectContaining({ weight: 195, reps: 6, weight_unit: 'lb' }))
    expect(sets(sync)[2].id).toBeGreaterThan(0) // temporary id replaced by the server id
  })

  it('removes a set and renumbers the rest', async () => {
    const workout = makeWorkout({ exercises: [makeExercise(3, { sets: [makeSet(1, 0), makeSet(2, 1), makeSet(3, 2)] })] })
    const { api, sync } = setup(workout)
    sync.removeSet(2)
    expect(sets(sync).map((s) => [s.id, s.position])).toEqual([[1, 0], [3, 1]])
    await sync.flush()
    expect(api.removeSet).toHaveBeenCalledWith(2)
  })

  it('reorders exercises and sends the full order', async () => {
    const workout = makeWorkout({
      exercises: [makeExercise(3), makeExercise(4, { position: 1, exercise_name: 'Cable Fly' })],
    })
    const { api, sync } = setup(workout)
    sync.moveExercise(4, -1)
    expect(sync.workout!.exercises.map((e) => [e.id, e.position])).toEqual([[4, 0], [3, 1]])
    await sync.flush()
    expect(api.reorder).toHaveBeenCalledWith(7, [4, 3])
  })

  it('will not replace an exercise that has completed sets', () => {
    const { api, sync } = setup()
    sync.updateSet(31, { is_completed: true })
    expect(sync.replaceExercise(3, { id: 9, name: 'Dumbbell Bench Press', tracking_method: 'weight_reps' })).toBe(false)
    expect(api.replaceExercise).not.toHaveBeenCalled()
  })
})

describe('WorkoutSync offline queue', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('keeps changes queued while offline and restores them after a reload', async () => {
    const { api, storage, sync } = setup()
    api.updateSet.mockImplementation(networkDown)
    sync.updateSet(31, { weight: 190, reps: 7, is_completed: true })
    await sync.flush()
    expect(sync.getSnapshot()).toMatchObject({ pending: 1, offline: true })

    // The page is refreshed (or the app crashed): a new instance reads the device copy.
    const api2 = fakeApi()
    const restored = new WorkoutSync(api2, { userId: 1, storage })
    expect(restored.getSnapshot()).toMatchObject({ ready: true, pending: 1 })
    expect(restored.workout!.exercises[0].sets[0]).toMatchObject({ weight: '190', is_completed: true })

    await restored.refreshActive() // back online: pending edits go out before anything else
    expect(api2.updateSet).toHaveBeenCalledWith(31, { weight: 190, reps: 7, is_completed: true })
    expect(api2.active).not.toHaveBeenCalled()
    expect(restored.getSnapshot()).toMatchObject({ pending: 0, offline: false })
  })

  it('retries automatically after a network failure', async () => {
    const { api, sync } = setup()
    api.updateSet.mockImplementationOnce(networkDown)
    sync.updateSet(31, { reps: 8 })
    await sync.flush()
    expect(sync.getSnapshot().pending).toBe(1)
    await vi.advanceTimersByTimeAsync(2500)
    expect(api.updateSet).toHaveBeenCalledTimes(2)
    expect(sync.getSnapshot().pending).toBe(0)
  })

  it('maps temporary ids of sets created offline to server ids', async () => {
    const { api, sync } = setup()
    api.addSet.mockImplementationOnce(networkDown)
    const tempId = sync.addSet(3)!
    expect(tempId).toBeLessThan(0)
    sync.updateSet(tempId, { weight: 200, reps: 3, is_completed: true })
    await sync.flush()
    expect(sync.getSnapshot().pending).toBe(2)

    api.addSet.mockResolvedValueOnce(makeSet(555, 2))
    await sync.flush()
    expect(api.updateSet).toHaveBeenCalledWith(555, { weight: 200, reps: 3, is_completed: true })
    expect(sets(sync).map((s) => s.id)).toContain(555)
  })

  it('starts a workout offline from a template and syncs it with its client id later', async () => {
    const api = fakeApi()
    const storage = memoryStorage()
    const sync = new WorkoutSync(api, { userId: 1, storage })
    const template: WorkoutTemplate = {
      id: 5, name: 'Push A', program_id: 1, program_name: 'PPL', program_version_id: 2, day_of_week: 1,
      position: 0, notes: null,
      exercises: [{ id: 50, exercise_id: 1, exercise_name: 'Barbell Bench Press', position: 0, target_sets: 2,
        rep_min: 5, rep_max: 8, rest_seconds: 180, superset_group: null, notes: null }],
    }
    api.start.mockImplementation(networkDown)
    await sync.start({ template_id: 5 }, template, 'lb')

    const local = sync.workout!
    expect(local.id).toBeLessThan(0)
    expect(local.exercises[0].sets).toHaveLength(2)
    const clientId = api.start.mock.calls[0][0].client_id
    expect(clientId).toMatch(/^[0-9a-f-]{36}$/)

    sync.updateSet(local.exercises[0].sets[1].id, { weight: 185, reps: 8, is_completed: true })
    await sync.flush()
    expect(sync.getSnapshot().pending).toBe(2)

    // Back online: the same client id is sent, so a request that did reach the server is not duplicated.
    const server = makeWorkout({ id: 70, exercises: [makeExercise(71, { sets: [makeSet(711, 0), makeSet(712, 1)] })] })
    api.start.mockResolvedValue(server)
    await sync.flush()
    expect(api.start).toHaveBeenLastCalledWith({ template_id: 5, client_id: clientId })
    expect(api.updateSet).toHaveBeenCalledWith(712, { weight: 185, reps: 8, is_completed: true })
    expect(sync.workout!.id).toBe(70)
    expect(sync.workout!.exercises[0].previous?.session_id).toBe(90)
  })

  it('drops a change the server rejects and reloads the server copy', async () => {
    const { api, sync } = setup()
    api.replaceExercise.mockRejectedValueOnce(new ApiError(409, 'Cannot replace an exercise that already has completed sets'))
    api.get.mockResolvedValueOnce(makeWorkout({ name: 'From server' }))
    sync.replaceExercise(3, { id: 9, name: 'Dumbbell Bench Press', tracking_method: 'weight_reps' })
    expect(sync.workout!.exercises[0].exercise_name).toBe('Dumbbell Bench Press')
    await sync.flush()
    expect(sync.getSnapshot().pending).toBe(0)
    expect(sync.getSnapshot().error).toMatch(/not saved/)
    expect(sync.workout!.name).toBe('From server')
    expect(sync.workout!.exercises[0].exercise_name).toBe('Barbell Bench Press')
  })

  it('refuses to finish while changes are waiting for the network', async () => {
    const { api, sync } = setup()
    api.updateSet.mockImplementation(networkDown)
    sync.updateSet(31, { reps: 8 })
    await expect(sync.finish()).rejects.toThrow(/offline/i)
    expect(api.finish).not.toHaveBeenCalled()
    expect(sync.workout).not.toBeNull()
  })

  it('finishes and clears the device copy when everything is sent', async () => {
    const { api, storage, sync } = setup()
    sync.updateSet(31, { reps: 8, is_completed: true })
    const result = await sync.finish()
    expect(result.status).toBe('completed')
    expect(api.finish).toHaveBeenCalledWith(7)
    expect(sync.workout).toBeNull()
    expect(storage.getItem(ACTIVE_WORKOUT_KEY)).toBeNull()
  })

  it('ignores a device copy saved by another user', () => {
    const { storage } = setup()
    const other = new WorkoutSync(fakeApi(), { userId: 2, storage })
    expect(other.workout).toBeNull()
    expect(other.getSnapshot().ready).toBe(false)
  })

  it('takes the server copy when nothing is pending, and clears it when there is no active workout', async () => {
    const api = fakeApi()
    const sync = new WorkoutSync(api, { userId: 1, storage: memoryStorage() })
    await sync.refreshActive()
    expect(sync.workout?.id).toBe(7)
    api.active.mockRejectedValueOnce(new ApiError(404, 'No active workout'))
    await sync.refreshActive()
    expect(sync.workout).toBeNull()
    expect(sync.getSnapshot().ready).toBe(true)
  })

  it('shows the already active workout when starting returns 409', async () => {
    const api = fakeApi()
    const sync = new WorkoutSync(api, { userId: 1, storage: memoryStorage() })
    api.start.mockRejectedValueOnce(new ApiError(409, 'A workout is already in progress'))
    api.active.mockResolvedValueOnce(makeWorkout({ id: 99, name: 'Already running' }))
    await sync.start({}, null, 'lb')
    expect(sync.workout).toMatchObject({ id: 99, name: 'Already running' })
  })
})
