import { Archive, ArchiveRestore, ArrowLeft, ChevronRight, Pencil } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { Tag } from '../../components/exercises/controls'
import { Card, ErrorText, SecondaryButton } from '../../components/ui'
import { ApiError } from '../../services/api'
import { exercisesApi, labelize } from '../../services/exercises'
import { useAuth } from '../../stores/auth-context'
import type { Exercise, ExercisePreference } from '../../types/exercise'
import { TRACKING_LABELS } from './options'
import { PreferenceForm } from './PreferenceForm'

interface Loaded {
  id: number
  exercise: Exercise | null
  preference: ExercisePreference | null
  error: string | null
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5 text-sm">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  )
}

export default function ExerciseDetail() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { user } = useAuth()
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [archiveError, setArchiveError] = useState<string | null>(null)
  const [archiving, setArchiving] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([exercisesApi.get(id), exercisesApi.getPreference(id)])
      .then(([exercise, preference]) => !cancelled && setLoaded({ id, exercise, preference, error: null }))
      .catch((err: unknown) => {
        if (cancelled) return
        const error = err instanceof ApiError && err.status === 404 ? 'Exercise not found' : 'Could not load this exercise'
        setLoaded({ id, exercise: null, preference: null, error })
      })
    return () => {
      cancelled = true
    }
  }, [id])

  const back = (
    <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm text-muted hover:text-neutral-100">
      <ArrowLeft size={16} aria-hidden /> Back
    </button>
  )

  if (!loaded || loaded.id !== id) return <div className="space-y-4">{back}<p className="text-sm text-muted">Loading…</p></div>
  if (!loaded.exercise || !loaded.preference) {
    return (
      <div className="space-y-4">
        {back}
        <ErrorText>{loaded.error}</ErrorText>
        <Link to="/exercises" className="text-sm text-accent hover:underline">Go to the exercise library</Link>
      </div>
    )
  }
  const { exercise, preference } = loaded
  const primary = exercise.muscles.filter((m) => m.role === 'primary')
  const secondary = exercise.muscles.filter((m) => m.role === 'secondary')

  async function toggleArchived() {
    setArchiving(true)
    setArchiveError(null)
    try {
      const updated = await exercisesApi.setArchived(exercise.id, !exercise.is_archived)
      setLoaded((current) => current && { ...current, exercise: updated })
    } catch (err) {
      setArchiveError(err instanceof ApiError ? err.message : 'Could not update this exercise')
    } finally {
      setArchiving(false)
    }
  }

  return (
    <div className="space-y-4">
      {back}
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold">{exercise.name}</h1>
          {exercise.is_custom && <Tag tone="accent">Custom</Tag>}
          {exercise.is_archived && <Tag>Archived</Tag>}
        </div>
        <p className="mt-1 text-sm text-muted">
          {labelize(exercise.category)} · {labelize(exercise.mechanics)} · {labelize(exercise.movement_pattern)}
        </p>
      </div>

      <Card>
        <h2 className="mb-3 font-semibold">Muscles</h2>
        <div className="space-y-3">
          <div>
            <p className="mb-1.5 text-xs text-muted uppercase">Primary</p>
            <div className="flex flex-wrap gap-2">
              {primary.map((m) => <Tag key={m.slug} tone="accent">{m.name}</Tag>)}
            </div>
          </div>
          {secondary.length > 0 && (
            <div>
              <p className="mb-1.5 text-xs text-muted uppercase">Secondary</p>
              <div className="flex flex-wrap gap-2">
                {secondary.map((m) => <Tag key={m.slug}>{m.name}</Tag>)}
              </div>
            </div>
          )}
        </div>
      </Card>

      <Card>
        <h2 className="mb-1 font-semibold">Details</h2>
        <dl className="divide-y divide-line">
          <Row label="Equipment">{exercise.equipment.length ? exercise.equipment.map(labelize).join(', ') : 'None'}</Row>
          <Row label="Tracking">{TRACKING_LABELS[exercise.tracking_method]}</Row>
          <Row label="Difficulty">{labelize(exercise.difficulty)}</Row>
          <Row label="Type">{labelize(exercise.mechanics)}</Row>
        </dl>
      </Card>

      {exercise.instructions && (
        <Card>
          <h2 className="mb-2 font-semibold">How to do it</h2>
          <p className="text-sm whitespace-pre-line text-neutral-300">{exercise.instructions}</p>
        </Card>
      )}

      {exercise.alternatives.length > 0 && (
        <Card className="!p-0">
          <h2 className="px-5 pt-5 pb-2 font-semibold">Alternatives</h2>
          <ul className="divide-y divide-line">
            {exercise.alternatives.map((alt) => (
              <li key={alt.id}>
                <Link to={`/exercises/${alt.id}`} className="flex items-center justify-between px-5 py-3 hover:bg-surface-2">
                  <span>
                    <span className="block text-sm font-medium">{alt.name}</span>
                    <span className="text-xs text-muted">{labelize(alt.category)}</span>
                  </span>
                  <ChevronRight size={18} className="text-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <h2 className="font-semibold">Your settings</h2>
        <p className="mb-4 text-sm text-muted">Used as defaults when you add this exercise and by your AI coach.</p>
        <PreferenceForm
          key={exercise.id}
          exerciseId={exercise.id}
          initial={preference}
          defaultUnit={user?.profile.weight_unit ?? 'kg'}
        />
      </Card>

      {exercise.is_custom && (
        <div className="space-y-2">
          {archiveError && <ErrorText>{archiveError}</ErrorText>}
          <div className="grid grid-cols-2 gap-3">
            <Link
              to={`/exercises/${exercise.id}/edit`}
              className="flex h-11 items-center justify-center gap-1.5 rounded-xl border border-line text-sm font-medium hover:border-neutral-500"
            >
              <Pencil size={16} aria-hidden /> Edit
            </Link>
            <SecondaryButton onClick={toggleArchived} disabled={archiving} className="flex items-center justify-center gap-1.5">
              {exercise.is_archived ? <ArchiveRestore size={16} aria-hidden /> : <Archive size={16} aria-hidden />}
              {exercise.is_archived ? 'Unarchive' : 'Archive'}
            </SecondaryButton>
          </div>
          <p className="text-xs text-muted">
            Archived exercises are hidden from the library and pickers but stay in your workout history.
          </p>
        </div>
      )}
    </div>
  )
}
