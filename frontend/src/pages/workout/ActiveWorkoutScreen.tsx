import { CloudOff, Loader2, Pause, Pencil, Play, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button, ErrorText, SecondaryButton, Sheet } from '../../components/ui'
import { elapsedSeconds, formatClock } from '../../components/workout/format'
import { useNow } from '../../components/workout/hooks'
import { RestTimer } from '../../components/workout/RestTimer'
import { WorkoutEditor } from '../../components/workout/WorkoutEditor'
import type { WeightUnit } from '../../types/api'
import type { WorkoutFinishResult } from '../../types/workout'
import type { SyncSnapshot, WorkoutSync } from './sync'

function SyncStatus({ snapshot }: { snapshot: SyncSnapshot }) {
  if (snapshot.pending && snapshot.offline) {
    return (
      <span className="flex items-center gap-1 text-xs text-amber-300">
        <CloudOff size={14} aria-hidden /> Offline · {snapshot.pending} unsaved
      </span>
    )
  }
  if (snapshot.pending || snapshot.syncing) {
    return (
      <span className="flex items-center gap-1 text-xs text-muted">
        <Loader2 size={14} className="animate-spin" aria-hidden /> Saving…
      </span>
    )
  }
  return <span className="text-xs text-muted">Saved</span>
}

/** The live workout screen (spec 9.3). */
export function ActiveWorkoutScreen({
  sync,
  snapshot,
  unit,
  onFinished,
}: {
  sync: WorkoutSync
  snapshot: SyncSnapshot
  unit: WeightUnit
  onFinished: (result: WorkoutFinishResult) => void
}) {
  const workout = snapshot.workout!
  const paused = workout.status === 'paused'
  const now = useNow(1000, !paused)
  const [rest, setRest] = useState<{ endsAt: number; total: number } | null>(null)
  const [confirm, setConfirm] = useState<'finish' | 'discard' | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editingName, setEditingName] = useState(false)
  const [name, setName] = useState(workout.name)
  const [notes, setNotes] = useState(workout.notes ?? '')

  const allSets = workout.exercises.flatMap((e) => e.sets)
  const notDone = allSets.filter((s) => !s.is_completed).length

  async function finish() {
    setBusy(true)
    setError(null)
    try {
      onFinished(await sync.finish())
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not finish the workout')
      setConfirm(null)
    } finally {
      setBusy(false)
    }
  }

  async function discard() {
    setBusy(true)
    try {
      await sync.discard()
    } catch {
      setError('Could not delete the workout. Check your connection and try again.')
      setConfirm(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={`space-y-4 ${rest ? 'pb-20' : ''}`}>
      <div className="sticky top-0 z-30 -mx-5 border-b border-line bg-surface/95 px-5 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            {editingName ? (
              <input
                autoFocus
                aria-label="Workout name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => {
                  setEditingName(false)
                  const trimmed = name.trim()
                  if (trimmed && trimmed !== workout.name) sync.updateWorkout({ name: trimmed })
                  else setName(workout.name)
                }}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                className="h-9 w-full rounded-lg bg-surface-2 px-2 text-lg font-semibold"
              />
            ) : (
              <button
                onClick={() => setEditingName(true)}
                className="flex max-w-full items-center gap-1.5 text-left"
                aria-label={`Rename workout ${workout.name}`}
              >
                <h1 className="truncate text-lg font-semibold">{workout.name}</h1>
                <Pencil size={14} className="shrink-0 text-muted" aria-hidden />
              </button>
            )}
            <SyncStatus snapshot={snapshot} />
          </div>
          <span
            role="timer"
            aria-label="Elapsed time"
            className={`text-2xl font-semibold tabular-nums ${paused ? 'text-amber-300' : ''}`}
          >
            {formatClock(elapsedSeconds(workout, now))}
          </span>
          <button
            aria-label={paused ? 'Resume workout' : 'Pause workout'}
            onClick={() => sync.updateWorkout({ status: paused ? 'in_progress' : 'paused' })}
            className="grid size-11 place-items-center rounded-xl bg-surface-2"
          >
            {paused ? <Play size={20} aria-hidden /> : <Pause size={20} aria-hidden />}
          </button>
        </div>
      </div>

      {paused && (
        <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          Paused. The timer is stopped until you resume.
        </p>
      )}
      {snapshot.error && (
        <div onClick={() => sync.dismissError()}>
          <ErrorText>{snapshot.error}</ErrorText>
        </div>
      )}
      {error && <ErrorText>{error}</ErrorText>}

      <WorkoutEditor
        workout={workout}
        sync={sync}
        unit={unit}
        onSetCompleted={(seconds) => setRest({ endsAt: Date.now() + seconds * 1000, total: seconds })}
      />

      <label className="block">
        <span className="mb-1.5 block text-sm text-muted">Workout notes</span>
        <textarea
          value={notes}
          rows={2}
          placeholder="How did it feel? Sleep, energy, anything to remember."
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => notes !== (workout.notes ?? '') && sync.updateWorkout({ notes: notes || null })}
          className="w-full rounded-xl border border-line bg-surface-2 p-3 text-base text-neutral-100"
        />
      </label>

      <div className="space-y-2 pt-2">
        <Button onClick={() => setConfirm('finish')} disabled={busy}>
          Finish workout
        </Button>
        <button
          onClick={() => setConfirm('discard')}
          className="flex h-11 w-full items-center justify-center gap-1.5 text-sm text-red-300"
        >
          <Trash2 size={16} aria-hidden /> Discard workout
        </button>
      </div>

      {rest && (
        <RestTimer
          endsAt={rest.endsAt}
          total={rest.total}
          onChange={(endsAt, total) => setRest({ endsAt, total })}
          onDismiss={() => setRest(null)}
        />
      )}

      {confirm === 'finish' && (
        <Sheet title="Finish workout?" onClose={() => setConfirm(null)}>
          <p className="mb-4 text-sm text-muted">
            {allSets.length - notDone} sets done
            {notDone > 0 && `, ${notDone} not ticked off (they are kept as not done)`}.
          </p>
          <div className="space-y-2">
            <Button onClick={finish} disabled={busy}>
              {busy ? 'Finishing…' : 'Finish'}
            </Button>
            <SecondaryButton className="w-full" onClick={() => setConfirm(null)}>
              Keep going
            </SecondaryButton>
          </div>
        </Sheet>
      )}
      {confirm === 'discard' && (
        <Sheet title="Discard workout?" onClose={() => setConfirm(null)}>
          <p className="mb-4 text-sm text-muted">This deletes the workout and every set in it. It cannot be undone.</p>
          <div className="space-y-2">
            <button
              onClick={discard}
              disabled={busy}
              className="h-12 w-full rounded-xl bg-red-500 font-semibold text-white disabled:opacity-50"
            >
              Delete workout
            </button>
            <SecondaryButton className="w-full" onClick={() => setConfirm(null)}>
              Cancel
            </SecondaryButton>
          </div>
        </Sheet>
      )}
    </div>
  )
}
