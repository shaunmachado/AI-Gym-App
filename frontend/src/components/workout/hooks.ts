import { useEffect, useState, useSyncExternalStore } from 'react'
import { workoutsApi } from '../../services/workouts'
import { useAuth } from '../../stores/auth-context'
import { activeWorkoutSync, type SyncSnapshot, type WorkoutSync } from '../../pages/workout/sync'

/** Current time in ms, refreshed every `intervalMs` while `enabled`. */
export function useNow(intervalMs = 1000, enabled = true): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!enabled) return
    const handle = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(handle)
  }, [intervalMs, enabled])
  return now
}

export function useSyncSnapshot(sync: WorkoutSync): SyncSnapshot {
  return useSyncExternalStore(sync.subscribe, sync.getSnapshot)
}

/** The signed-in user's active-workout sync object (shared across screens). */
export function useActiveWorkoutSync(): WorkoutSync {
  const { user } = useAuth()
  return activeWorkoutSync(user?.id ?? 0, workoutsApi)
}
