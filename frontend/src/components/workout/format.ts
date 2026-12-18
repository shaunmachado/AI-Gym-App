import type { WeightUnit } from '../../types/api'
import type { PreviousSet, SetChanges, SetType, WorkoutDetail, WorkoutExercise, WorkoutSet } from '../../types/workout'
import { formatWeight } from '../../utils/units'

/** "42:15", or "1:02:03" past an hour. */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = seconds % 60
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`
}

/** "1 h 5 min" / "45 min". */
export function formatDuration(totalSeconds: number | null): string {
  if (totalSeconds === null) return '—'
  const minutes = Math.round(totalSeconds / 60)
  const h = Math.floor(minutes / 60)
  return h ? `${h} h ${minutes % 60} min` : `${minutes} min`
}

/** Seconds of training so far: wall time minus pauses (frozen while paused or after finishing). */
export function elapsedSeconds(
  workout: Pick<WorkoutDetail, 'started_at' | 'paused_at' | 'paused_seconds' | 'ended_at'>,
  nowMs: number,
): number {
  const end = workout.paused_at ?? workout.ended_at
  const endMs = end ? Date.parse(end) : nowMs
  return Math.max(0, Math.floor((endMs - Date.parse(workout.started_at)) / 1000) - workout.paused_seconds)
}

export function formatDate(iso: string, withYear = false): string {
  const date = new Date(iso)
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: withYear || !sameYear ? 'numeric' : undefined,
  })
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** "185 × 8", with the unit when it differs from the user's unit; "45 s" for timed sets. */
export function formatSet(set: Pick<PreviousSet, 'weight' | 'weight_unit' | 'reps' | 'duration_seconds'>, unit: WeightUnit) {
  if (set.weight === null && set.reps === null && set.duration_seconds !== null) return `${set.duration_seconds} s`
  const reps = set.reps ?? '—'
  if (set.weight === null) return `${reps} reps`
  const weight = formatWeight(set.weight, set.weight_unit && set.weight_unit !== unit ? set.weight_unit : undefined)
  return `${weight} × ${reps}`
}

export const SET_TYPES: { value: SetType; label: string; short: string }[] = [
  { value: 'working', label: 'Working', short: '' },
  { value: 'warmup', label: 'Warm-up', short: 'W' },
  { value: 'drop', label: 'Drop', short: 'D' },
  { value: 'failure', label: 'Failure', short: 'F' },
  { value: 'backoff', label: 'Back-off', short: 'B' },
  { value: 'amrap', label: 'AMRAP', short: 'A' },
]

/** Label for the set column: warm-ups show "W", other sets are numbered without warm-ups. */
export function setLabel(sets: WorkoutSet[], index: number): string {
  const set = sets[index]
  if (set.set_type === 'warmup') return 'W'
  const number = sets.slice(0, index + 1).filter((s) => s.set_type !== 'warmup').length
  const short = SET_TYPES.find((t) => t.value === set.set_type)?.short
  return short ? `${number}${short}` : String(number)
}

/** The previous workout's set shown next to this one (same position, or the last one). */
export function previousFor(exercise: WorkoutExercise, index: number): PreviousSet | undefined {
  const sets = exercise.previous?.sets
  if (!sets?.length) return undefined
  return sets[index] ?? undefined
}

/**
 * What a set would be logged as if completed without typing: the weight of the set above
 * (this workout), else the previous workout's; reps from the previous workout, else the
 * set above, else the top of the target range.
 */
export function suggestionFor(exercise: WorkoutExercise, index: number): { weight: string | null; unit: WeightUnit | null; reps: number | null } {
  const above = [...exercise.sets.slice(0, index)].reverse().find((s) => s.weight !== null || s.reps !== null)
  const previous = previousFor(exercise, index)
  const weight = above?.weight ?? previous?.weight ?? null
  const unit = above?.weight !== null && above?.weight !== undefined ? above.weight_unit : (previous?.weight_unit ?? null)
  const reps = previous?.reps ?? above?.reps ?? exercise.rep_max ?? exercise.rep_min ?? null
  return { weight, unit, reps }
}

/** Changes that complete a set in one tap, filling empty values from the suggestion. */
export function completionChanges(exercise: WorkoutExercise, index: number): SetChanges {
  const set = exercise.sets[index]
  const changes: SetChanges = { is_completed: true }
  const suggestion = suggestionFor(exercise, index)
  if (set.weight === null && suggestion.weight !== null) {
    changes.weight = Number(suggestion.weight)
    if (suggestion.unit) changes.weight_unit = suggestion.unit
  }
  if (set.reps === null && suggestion.reps !== null && exercise.tracking_method !== 'duration') changes.reps = suggestion.reps
  return changes
}

/** Parse a number typed by the user; empty means "no value". Returns undefined when invalid. */
export function parseNumber(text: string): number | null | undefined {
  const trimmed = text.trim().replace(',', '.')
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) && value >= 0 ? value : undefined
}

/** ISO string to the value of an <input type="datetime-local"> (local time). */
export function toLocalInput(iso: string): string {
  const date = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}
