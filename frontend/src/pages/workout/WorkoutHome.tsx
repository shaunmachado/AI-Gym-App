import { CalendarClock, ChevronRight, History, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Button, Card, ErrorText } from '../../components/ui'
import { useActiveWorkoutSync, useSyncSnapshot } from '../../components/workout/hooks'
import { ApiError } from '../../services/api'
import { workoutsApi } from '../../services/workouts'
import { useAuth } from '../../stores/auth-context'
import type { WeightUnit } from '../../types/api'
import type { NextWorkout, WorkoutFinishResult, WorkoutTemplate } from '../../types/workout'
import { ActiveWorkoutScreen } from './ActiveWorkoutScreen'
import { FinishSummary } from './FinishSummary'
import type { WorkoutSync } from './sync'

const WEEKDAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

const REASONS: Record<NextWorkout['reason'], string> = {
  scheduled_today: 'Scheduled for today',
  next_in_rotation: 'Next in your rotation',
  rest_day: 'Rest day today',
  no_active_program: 'No active program',
}

function TemplateRow({ template, onStart, disabled }: { template: WorkoutTemplate; onStart: () => void; disabled: boolean }) {
  return (
    <li>
      <button
        onClick={onStart}
        disabled={disabled}
        className="flex w-full items-center gap-3 py-3 text-left hover:text-accent disabled:opacity-50"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{template.name}</span>
          <span className="block truncate text-xs text-muted">
            {[
              template.program_name,
              template.day_of_week ? WEEKDAYS[template.day_of_week] : null,
              `${template.exercises.length} exercises`,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </span>
        <ChevronRight size={18} className="text-muted" aria-hidden />
      </button>
    </li>
  )
}

function StartScreen({ sync, unit }: { sync: WorkoutSync; unit: WeightUnit }) {
  const [next, setNext] = useState<NextWorkout | null>(null)
  const [templates, setTemplates] = useState<WorkoutTemplate[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // Both endpoints belong to the program builder; the screen works without them.
    workoutsApi.nextWorkout().then(setNext, () => setNext(null))
    workoutsApi.templates().then(setTemplates, () => setTemplates([]))
  }, [])

  async function start(body: { template_id?: number; name?: string }, template: WorkoutTemplate | null) {
    setBusy(true)
    setError(null)
    try {
      await sync.start(body, template, unit)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not start the workout')
    } finally {
      setBusy(false)
    }
  }

  const nextTemplate = next?.template ?? null

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Workout</h1>
        <Link
          to="/workout/history"
          className="flex h-11 items-center gap-1.5 rounded-xl px-3 text-sm text-muted hover:bg-surface-2 hover:text-neutral-100"
        >
          <History size={16} aria-hidden /> History
        </Link>
      </div>
      {error && <ErrorText>{error}</ErrorText>}

      <Card>
        <p className="mb-1 flex items-center gap-1.5 text-xs text-muted">
          <CalendarClock size={14} aria-hidden /> {next ? REASONS[next.reason] : 'Up next'}
        </p>
        {nextTemplate ? (
          <>
            <h2 className="mb-1 text-xl font-semibold">{nextTemplate.name}</h2>
            <p className="mb-4 text-sm text-muted">
              {nextTemplate.exercises.map((e) => e.exercise_name).join(', ') || 'No exercises yet'}
            </p>
            <Button onClick={() => start({ template_id: nextTemplate.id }, nextTemplate)} disabled={busy}>
              Start next workout
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted">
            {next?.reason === 'rest_day'
              ? 'Nothing scheduled today. Pick a template below or start an empty workout.'
              : 'Set up a program to get your next workout here, or start one below.'}{' '}
            {next?.reason !== 'rest_day' && (
              <Link to="/programs" className="text-accent">
                Programs
              </Link>
            )}
          </p>
        )}
      </Card>

      <button
        onClick={() => start({}, null)}
        disabled={busy}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-line font-semibold hover:border-accent disabled:opacity-50"
      >
        <Plus size={18} aria-hidden /> Empty workout
      </button>

      <section>
        <h2 className="mb-1 text-sm font-semibold text-muted uppercase">Start from a template</h2>
        {templates === null ? (
          <p className="py-3 text-sm text-muted">Loading templates…</p>
        ) : templates.length === 0 ? (
          <p className="py-3 text-sm text-muted">No templates yet.</p>
        ) : (
          <ul className="divide-y divide-line">
            {templates.map((template) => (
              <TemplateRow
                key={template.id}
                template={template}
                disabled={busy}
                onStart={() => start({ template_id: template.id }, template)}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/** /workout: the active workout if there is one, otherwise ways to start one. */
export function WorkoutHome() {
  const { user } = useAuth()
  const unit: WeightUnit = user?.profile.weight_unit ?? 'lb'
  const sync = useActiveWorkoutSync()
  const snapshot = useSyncSnapshot(sync)
  const [summary, setSummary] = useState<WorkoutFinishResult | null>(null)

  useEffect(() => {
    void sync.refreshActive()
  }, [sync])

  if (summary) return <FinishSummary result={summary} onDone={() => setSummary(null)} />
  if (!snapshot.ready) return <p className="py-10 text-center text-sm text-muted">Loading…</p>
  const workout = snapshot.workout
  if (workout && (workout.status === 'in_progress' || workout.status === 'paused')) {
    return <ActiveWorkoutScreen sync={sync} snapshot={snapshot} unit={unit} onFinished={setSummary} />
  }
  return <StartScreen sync={sync} unit={unit} />
}
