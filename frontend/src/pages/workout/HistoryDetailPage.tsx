import { ArrowLeft, Pencil, Repeat2, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Button, Card, ErrorText, SecondaryButton, Sheet } from '../../components/ui'
import { formatDateTime, formatDuration, formatSet, setLabel, toLocalInput } from '../../components/workout/format'
import { useActiveWorkoutSync, useSyncSnapshot } from '../../components/workout/hooks'
import { WorkoutEditor } from '../../components/workout/WorkoutEditor'
import { ApiError } from '../../services/api'
import { workoutsApi } from '../../services/workouts'
import { useAuth } from '../../stores/auth-context'
import type { WeightUnit } from '../../types/api'
import type { WorkoutDetail } from '../../types/workout'
import { formatWeight } from '../../utils/units'
import { newClientId, WorkoutSync } from './sync'

function WorkoutView({ workout, unit }: { workout: WorkoutDetail; unit: WeightUnit }) {
  return (
    <div className="space-y-3">
      {workout.exercises.map((exercise) => (
        <Card key={exercise.id} className="p-4">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h3 className="truncate font-semibold">{exercise.exercise_name}</h3>
            <Link to={`/workout/exercise/${exercise.exercise_id}`} className="shrink-0 text-xs text-muted hover:text-accent">
              History
            </Link>
          </div>
          {exercise.notes && <p className="mb-2 text-sm text-muted italic">{exercise.notes}</p>}
          <ol className="space-y-1 text-sm">
            {exercise.sets.map((set, index) => (
              <li key={set.id} className={`flex gap-3 tabular-nums ${set.is_completed ? '' : 'text-neutral-500'}`}>
                <span className="w-8 text-muted">{setLabel(exercise.sets, index)}</span>
                <span className="flex-1">{set.is_completed ? formatSet(set, unit) : 'not done'}</span>
                {set.rir !== null && <span className="text-muted">RIR {Number(set.rir)}</span>}
                {set.rpe !== null && <span className="text-muted">RPE {Number(set.rpe)}</span>}
              </li>
            ))}
          </ol>
        </Card>
      ))}
    </div>
  )
}

function EditPanel({ sync, unit }: { sync: WorkoutSync; unit: WeightUnit }) {
  const snapshot = useSyncSnapshot(sync)
  const workout = snapshot.workout
  if (!workout) return null
  return (
    <div className="space-y-4">
      {snapshot.error && <ErrorText>{snapshot.error}</ErrorText>}
      <Card className="space-y-3 p-4">
        <label className="block text-sm text-muted">
          Name
          <input
            defaultValue={workout.name}
            onBlur={(e) => e.target.value.trim() && e.target.value !== workout.name && sync.updateWorkout({ name: e.target.value.trim() })}
            className="mt-1 h-11 w-full rounded-xl border border-line bg-surface-2 px-3 text-base text-neutral-100"
          />
        </label>
        <div className="grid grid-cols-2 gap-2">
          {(['started_at', 'ended_at'] as const).map((field) => (
            <label key={field} className="block text-sm text-muted">
              {field === 'started_at' ? 'Started' : 'Ended'}
              <input
                type="datetime-local"
                defaultValue={workout[field] ? toLocalInput(workout[field]!) : ''}
                onBlur={(e) => e.target.value && sync.updateWorkout({ [field]: new Date(e.target.value).toISOString() })}
                className="mt-1 h-11 w-full rounded-xl border border-line bg-surface-2 px-2 text-sm text-neutral-100"
              />
            </label>
          ))}
        </div>
        <label className="block text-sm text-muted">
          Notes
          <textarea
            defaultValue={workout.notes ?? ''}
            rows={2}
            onBlur={(e) => e.target.value !== (workout.notes ?? '') && sync.updateWorkout({ notes: e.target.value || null })}
            className="mt-1 w-full rounded-xl border border-line bg-surface-2 p-3 text-base text-neutral-100"
          />
        </label>
      </Card>
      <WorkoutEditor workout={workout} sync={sync} unit={unit} />
    </div>
  )
}

/** /workout/history/:id — one past workout, with edit, repeat and delete. */
export function HistoryDetailPage() {
  const { id } = useParams()
  const workoutId = Number(id)
  const navigate = useNavigate()
  const { user } = useAuth()
  const unit: WeightUnit = user?.profile.weight_unit ?? 'lb'
  const activeSync = useActiveWorkoutSync()
  // Edits to a past workout go through the same optimistic queue, kept in memory only.
  const editSync = useMemo(() => new WorkoutSync(workoutsApi, { userId: user?.id ?? 0, storage: null }), [user?.id])
  const [workout, setWorkout] = useState<WorkoutDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    workoutsApi.get(workoutId).then(setWorkout, (err) =>
      setError(err instanceof ApiError && err.status === 404 ? 'Workout not found' : 'Could not load the workout'),
    )
  }, [workoutId])

  function startEditing() {
    if (!workout) return
    editSync.setWorkout(workout)
    setEditing(true)
  }

  async function stopEditing() {
    setBusy(true)
    await editSync.flush()
    setBusy(false)
    if (editSync.getSnapshot().pending) {
      setError('Some changes are not saved yet (offline). Stay on this page and try again.')
      return
    }
    setEditing(false)
    setWorkout(await workoutsApi.get(workoutId))
  }

  async function repeat() {
    setBusy(true)
    setError(null)
    try {
      activeSync.setWorkout(await workoutsApi.repeat(workoutId, { client_id: newClientId() }))
      navigate('/workout')
    } catch (err) {
      setError(
        err instanceof ApiError && err.status === 409
          ? 'Finish or discard your current workout before starting another.'
          : 'Could not start the workout',
      )
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    setBusy(true)
    try {
      await workoutsApi.remove(workoutId)
      navigate('/workout/history', { replace: true })
    } catch {
      setError('Could not delete the workout')
      setBusy(false)
      setConfirmDelete(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link to="/workout/history" aria-label="Back to history" className="grid size-11 place-items-center rounded-xl hover:bg-surface-2">
          <ArrowLeft size={20} aria-hidden />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-xl font-bold">{workout?.name ?? 'Workout'}</h1>
      </div>
      {error && <ErrorText>{error}</ErrorText>}
      {!workout ? (
        !error && <p className="py-6 text-center text-sm text-muted">Loading…</p>
      ) : editing ? (
        <>
          <EditPanel sync={editSync} unit={unit} />
          <Button onClick={() => void stopEditing()} disabled={busy}>
            {busy ? 'Saving…' : 'Done editing'}
          </Button>
        </>
      ) : (
        <>
          <Card className="p-4">
            <p className="text-sm text-muted">{formatDateTime(workout.started_at)}</p>
            <div className="mt-2 grid grid-cols-3 gap-2 text-center tabular-nums">
              <div>
                <p className="text-xs text-muted">Duration</p>
                <p className="font-semibold">{formatDuration(workout.duration_seconds)}</p>
              </div>
              <div>
                <p className="text-xs text-muted">Sets</p>
                <p className="font-semibold">{workout.completed_sets}</p>
              </div>
              <div>
                <p className="text-xs text-muted">Volume</p>
                <p className="font-semibold">{formatWeight(workout.volume, workout.volume_unit)}</p>
              </div>
            </div>
            {workout.notes && <p className="mt-3 text-sm text-neutral-300">{workout.notes}</p>}
          </Card>
          <WorkoutView workout={workout} unit={unit} />
          <div className="grid grid-cols-3 gap-2">
            <SecondaryButton onClick={startEditing} className="flex items-center justify-center gap-1.5">
              <Pencil size={16} aria-hidden /> Edit
            </SecondaryButton>
            <SecondaryButton onClick={() => void repeat()} disabled={busy} className="flex items-center justify-center gap-1.5">
              <Repeat2 size={16} aria-hidden /> Repeat
            </SecondaryButton>
            <SecondaryButton onClick={() => setConfirmDelete(true)} className="flex items-center justify-center gap-1.5 text-red-300">
              <Trash2 size={16} aria-hidden /> Delete
            </SecondaryButton>
          </div>
        </>
      )}

      {confirmDelete && (
        <Sheet title="Delete workout?" onClose={() => setConfirmDelete(false)}>
          <p className="mb-4 text-sm text-muted">This permanently deletes the workout and all its sets.</p>
          <div className="space-y-2">
            <button onClick={() => void remove()} disabled={busy}
              className="h-12 w-full rounded-xl bg-red-500 font-semibold text-white disabled:opacity-50">
              Delete workout
            </button>
            <SecondaryButton className="w-full" onClick={() => setConfirmDelete(false)}>
              Cancel
            </SecondaryButton>
          </div>
        </Sheet>
      )}
    </div>
  )
}
