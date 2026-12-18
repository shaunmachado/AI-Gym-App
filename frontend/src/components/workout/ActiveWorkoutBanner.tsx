import { Dumbbell } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import { elapsedSeconds, formatClock } from './format'
import { useActiveWorkoutSync, useNow, useSyncSnapshot } from './hooks'

/**
 * Small "workout in progress" link that keeps the active workout one tap away from any
 * screen (spec 9.3). Intended for the app layout or the Home page; hidden on /workout.
 * It reads the locally saved copy, so it makes no API calls.
 */
export function ActiveWorkoutBanner() {
  const sync = useActiveWorkoutSync()
  const { workout } = useSyncSnapshot(sync)
  const { pathname } = useLocation()
  const active = workout && (workout.status === 'in_progress' || workout.status === 'paused')
  const now = useNow(1000, Boolean(active))
  if (!active || pathname === '/workout') return null
  return (
    <Link
      to="/workout"
      className="flex items-center gap-3 rounded-2xl border border-accent/40 bg-accent/10 px-4 py-3 text-sm"
    >
      <Dumbbell size={18} className="text-accent" aria-hidden />
      <span className="flex-1 truncate font-medium">{workout.name}</span>
      <span className="tabular-nums text-muted">
        {workout.status === 'paused' ? 'Paused' : formatClock(elapsedSeconds(workout, now))}
      </span>
      <span className="font-semibold text-accent">Resume</span>
    </Link>
  )
}
