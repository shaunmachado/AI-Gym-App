import { Archive, BookOpen, ChevronRight, Copy, Play, RotateCcw } from 'lucide-react'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { ScheduleToggle } from '../../components/programs/ScheduleToggle'
import { Button, Card, ErrorText, SecondaryButton, TextField } from '../../components/ui'
import { ApiError } from '../../services/api'
import { programsApi } from '../../services/programs'
import type { ProgramSummary, ScheduleType } from '../../types/program'

const message = (err: unknown, fallback: string) => (err instanceof ApiError ? err.message : fallback)

function CreateProgram({ onCreated }: { onCreated: (id: number) => void }) {
  const [name, setName] = useState('')
  const [schedule, setSchedule] = useState<ScheduleType>('weekly')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return
    setBusy(true)
    setError(null)
    try {
      const program = await programsApi.create({ name: name.trim(), schedule_type: schedule })
      onCreated(program.id)
    } catch (err) {
      setError(message(err, 'Could not create the program'))
      setBusy(false)
    }
  }

  return (
    <Card>
      <h2 className="mb-3 font-semibold">New program</h2>
      <form onSubmit={submit} className="space-y-3">
        <TextField
          id="program-name"
          label="Name"
          placeholder="e.g. Hypertrophy PPL"
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <ScheduleToggle value={schedule} onChange={setSchedule} />
        {error && <ErrorText>{error}</ErrorText>}
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy ? 'Creating…' : 'Create program'}
        </Button>
      </form>
    </Card>
  )
}

function ProgramCard({ program, busy, onAction }: {
  program: ProgramSummary
  busy: boolean
  onAction: (action: 'activate' | 'duplicate' | 'archive' | 'restore') => void
}) {
  const archived = program.archived_at !== null
  return (
    <li>
      <Card className={`p-4 ${program.is_active ? 'border-accent ring-1 ring-accent/40' : ''} ${archived ? 'opacity-70' : ''}`}>
        <Link to={`/programs/${program.id}`} className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="truncate font-semibold">{program.name}</h3>
              {program.is_active && (
                <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-medium text-accent">Active</span>
              )}
              {archived && <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-muted">Archived</span>}
            </div>
            <p className="text-sm text-muted">
              {program.schedule_type === 'weekly' ? 'Weekly' : 'Rotating'} · {program.template_count}{' '}
              {program.template_count === 1 ? 'day' : 'days'} · v{program.current_version_number}
            </p>
          </div>
          <ChevronRight size={18} className="text-muted" aria-hidden />
        </Link>
        <div className="mt-3 flex flex-wrap gap-2">
          {archived ? (
            <SecondaryButton disabled={busy} onClick={() => onAction('restore')} className="flex items-center gap-1.5">
              <RotateCcw size={15} aria-hidden /> Restore
            </SecondaryButton>
          ) : (
            <>
              {!program.is_active && (
                <SecondaryButton
                  disabled={busy}
                  onClick={() => onAction('activate')}
                  aria-label={`Activate ${program.name}`}
                  className="flex items-center gap-1.5"
                >
                  <Play size={15} aria-hidden /> Activate
                </SecondaryButton>
              )}
              <SecondaryButton
                disabled={busy}
                onClick={() => onAction('duplicate')}
                aria-label={`Duplicate ${program.name}`}
                className="flex items-center gap-1.5"
              >
                <Copy size={15} aria-hidden /> Duplicate
              </SecondaryButton>
              <SecondaryButton
                disabled={busy}
                onClick={() => onAction('archive')}
                aria-label={`Archive ${program.name}`}
                className="flex items-center gap-1.5"
              >
                <Archive size={15} aria-hidden /> Archive
              </SecondaryButton>
            </>
          )}
        </div>
      </Card>
    </li>
  )
}

/** /programs: the user's programs, the active one first and highlighted. */
export default function ProgramListPage() {
  const navigate = useNavigate()
  const [programs, setPrograms] = useState<ProgramSummary[] | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    () =>
      programsApi.list(showArchived).then(
        (items) => {
          setPrograms(items)
          setError(null)
        },
        (err) => setError(message(err, 'Could not load your programs')),
      ),
    [showArchived],
  )

  useEffect(() => {
    load()
  }, [load])

  async function act(program: ProgramSummary, action: 'activate' | 'duplicate' | 'archive' | 'restore') {
    if (action === 'archive' && !window.confirm(`Archive ${program.name}? Its workout history is kept.`)) return
    setBusy(true)
    try {
      if (action === 'activate') await programsApi.activate(program.id)
      if (action === 'duplicate') await programsApi.duplicate(program.id)
      if (action === 'archive') await programsApi.archive(program.id)
      if (action === 'restore') await programsApi.restore(program.id)
      await load()
    } catch (err) {
      setError(message(err, 'Something went wrong'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Programs</h1>
      {error && <ErrorText>{error}</ErrorText>}

      {programs === null ? (
        <p className="text-sm text-muted">Loading…</p>
      ) : programs.length === 0 ? (
        <Card>
          <p className="text-sm text-muted">
            No programs yet. Create one below, then add training days and exercises.
          </p>
        </Card>
      ) : (
        <ul className="space-y-3" aria-label="Your programs">
          {programs.map((program) => (
            <ProgramCard key={program.id} program={program} busy={busy} onAction={(a) => void act(program, a)} />
          ))}
        </ul>
      )}

      <label className="flex items-center gap-2 text-sm text-muted">
        <input
          type="checkbox"
          checked={showArchived}
          onChange={(e) => setShowArchived(e.target.checked)}
          className="size-4 accent-accent"
        />
        Show archived programs
      </label>

      <CreateProgram onCreated={(id) => navigate(`/programs/${id}`)} />

      <Link to="/exercises" className="block">
        <Card className="flex items-center gap-3 p-4 hover:border-neutral-500">
          <span className="grid size-10 place-items-center rounded-xl bg-accent/15 text-accent">
            <BookOpen size={20} aria-hidden />
          </span>
          <div className="flex-1">
            <h2 className="font-semibold">Exercise library</h2>
            <p className="text-sm text-muted">Browse exercises and create your own</p>
          </div>
          <ChevronRight size={18} className="text-muted" aria-hidden />
        </Card>
      </Link>
    </div>
  )
}
