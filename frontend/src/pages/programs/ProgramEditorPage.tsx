import { ArrowLeft, History, Play, Plus } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { ExercisePicker } from '../../components/ExercisePicker'
import { DayCard, type DayActions } from '../../components/programs/DayCard'
import { InlineText } from '../../components/programs/InlineFields'
import { ScheduleToggle } from '../../components/programs/ScheduleToggle'
import { Card, ErrorText, SecondaryButton } from '../../components/ui'
import { ApiError } from '../../services/api'
import { programsApi, templatesApi, weekdayName } from '../../services/programs'
import type { Program, ProgramVersion, Template } from '../../types/program'

const message = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback)

function VersionHistory({ versions }: { versions: ProgramVersion[] }) {
  return (
    <details className="rounded-2xl border border-line bg-surface-1 p-4">
      <summary className="flex cursor-pointer items-center gap-2 font-semibold">
        <History size={16} className="text-accent" aria-hidden /> Version history
      </summary>
      <ul className="mt-3 space-y-2 text-sm">
        {versions.map((v) => (
          <li key={v.id} className="flex items-baseline justify-between gap-3">
            <span>
              <span className="font-medium">v{v.version_number}</span>
              {v.is_current && <span className="ml-2 text-xs text-accent">current</span>}
              <span className="ml-2 text-muted">{v.change_summary}</span>
            </span>
            <span className="shrink-0 text-xs text-muted">
              {v.template_count} days · {new Date(v.created_at).toLocaleDateString()}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">
        Once you train with a version it is kept as history. Your next change starts a new version, so past
        workouts never change.
      </p>
    </details>
  )
}

function AddDay({ disabled, onAdd }: { disabled: boolean; onAdd: (name: string) => Promise<void> }) {
  const [name, setName] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    await onAdd(name.trim())
    setName('')
  }

  return (
    <form onSubmit={submit} className="flex gap-2">
      <input
        aria-label="New day name"
        placeholder="New day, e.g. Push A"
        maxLength={120}
        value={name}
        onChange={(e) => setName(e.target.value)}
        className="h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface-2 px-4 focus:border-accent focus:outline-none"
      />
      <SecondaryButton type="submit" disabled={disabled || !name.trim()} className="flex h-12 items-center gap-1.5">
        <Plus size={16} aria-hidden /> Add day
      </SecondaryButton>
    </form>
  )
}

/** /programs/:programId: edit a program's days and their exercises. */
export default function ProgramEditorPage() {
  const programId = Number(useParams().programId)
  const [program, setProgram] = useState<Program | null>(null)
  const [versions, setVersions] = useState<ProgramVersion[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pickerFor, setPickerFor] = useState<number | null>(null)

  const load = useCallback(
    () =>
      Promise.all([programsApi.get(programId), programsApi.versions(programId)]).then(([p, v]) => {
        setProgram(p)
        setVersions(v)
      }),
    [programId],
  )

  useEffect(() => {
    load().catch((err) => setError(message(err, 'Could not load the program')))
  }, [load])

  /** Run one change, then reload: a change can move days to a new version with new ids. */
  const run = useCallback(
    async (change: () => Promise<unknown>) => {
      setBusy(true)
      setError(null)
      try {
        await change()
      } catch (err) {
        setError(message(err, 'Could not save the change'))
      }
      try {
        await load()
      } catch (err) {
        setError(message(err, 'Could not reload the program'))
      } finally {
        setBusy(false)
      }
    },
    [load],
  )

  if (!program) {
    return (
      <div className="space-y-4">
        <BackLink />
        {error ? <ErrorText>{error}</ErrorText> : <p className="text-sm text-muted">Loading…</p>}
      </div>
    )
  }

  const days = [...program.current_version.templates].sort((a, b) => a.position - b.position)
  const frozen = versions.find((v) => v.is_current)?.is_used ?? false
  const weekly = program.schedule_type === 'weekly'

  const actionsFor = (day: Template): DayActions => ({
    update: (changes) => void run(() => templatesApi.update(day.id, changes)),
    duplicate: () => void run(() => templatesApi.duplicate(day.id)),
    remove: () => void run(() => templatesApi.remove(day.id)),
    addExercise: () => setPickerFor(day.id),
    updateExercise: (teId, changes) => void run(() => templatesApi.updateExercise(day.id, teId, changes)),
    removeExercise: (teId) => void run(() => templatesApi.removeExercise(day.id, teId)),
    reorderExercises: (ids) => void run(() => templatesApi.reorderExercises(day.id, ids)),
  })

  const weekPlan = weekly
    ? [1, 2, 3, 4, 5, 6, 7].map((d) => ({ day: d, names: days.filter((t) => t.day_of_week === d).map((t) => t.name) }))
    : []

  return (
    <div className="space-y-4">
      <BackLink />

      <Card className="space-y-3 p-4">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <InlineText
              key={`name-${program.name}`}
              label="Program name"
              value={program.name}
              required
              disabled={busy}
              className="text-2xl font-bold"
              onCommit={(name) => name && void run(() => programsApi.update(program.id, { name }))}
            />
            <InlineText
              key={`description-${program.description}`}
              label="Description"
              placeholder="Add a description"
              value={program.description}
              disabled={busy}
              className="text-sm text-muted"
              onCommit={(description) => void run(() => programsApi.update(program.id, { description }))}
            />
          </div>
          {program.is_active ? (
            <span className="mt-2 rounded-full bg-accent/15 px-3 py-1 text-xs font-medium text-accent">Active</span>
          ) : (
            <SecondaryButton
              disabled={busy || program.archived_at !== null}
              onClick={() => void run(() => programsApi.activate(program.id))}
              className="flex shrink-0 items-center gap-1.5"
            >
              <Play size={15} aria-hidden /> Activate
            </SecondaryButton>
          )}
        </div>
        <ScheduleToggle
          value={program.schedule_type}
          disabled={busy}
          onChange={(schedule_type) =>
            schedule_type !== program.schedule_type && void run(() => programsApi.update(program.id, { schedule_type }))
          }
        />
        <p className="text-xs text-muted">
          Version {program.current_version_number}
          {frozen && ' · used in a workout, so your next change saves as a new version'}
        </p>
      </Card>

      {weekly && days.length > 0 && (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-semibold">Week</h2>
          <ul className="grid grid-cols-7 gap-1 text-center text-xs" aria-label="Weekly schedule">
            {weekPlan.map(({ day, names }) => (
              <li key={day} className={`rounded-lg px-1 py-2 ${names.length ? 'bg-accent/15 text-accent' : 'bg-surface-2 text-muted'}`}>
                <span className="block font-semibold">{weekdayName(day)?.slice(0, 3)}</span>
                <span className="block truncate">{names.length ? names.join(', ') : 'Rest'}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {error && <ErrorText>{error}</ErrorText>}

      {days.length === 0 && (
        <Card>
          <p className="text-sm text-muted">
            Add your first training day below, for example “Push A”, then add exercises to it.
          </p>
        </Card>
      )}

      {days.map((day, i) => (
        <DayCard
          key={day.id}
          template={day}
          scheduleType={program.schedule_type}
          index={i}
          count={days.length}
          disabled={busy}
          actions={actionsFor(day)}
        />
      ))}

      <AddDay
        disabled={busy}
        onAdd={(name) => run(() => templatesApi.create({ name, program_id: program.id }))}
      />

      {versions.length > 0 && <VersionHistory versions={versions} />}

      {pickerFor !== null && (
        <ExercisePicker
          allowCreate
          onClose={() => setPickerFor(null)}
          onSelect={(exercise) => {
            const templateId = pickerFor
            setPickerFor(null)
            void run(() => templatesApi.addExercise(templateId, { exercise_id: exercise.id }))
          }}
        />
      )}
    </div>
  )
}

function BackLink() {
  return (
    <Link to="/programs" className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-neutral-100">
      <ArrowLeft size={16} aria-hidden /> Programs
    </Link>
  )
}
