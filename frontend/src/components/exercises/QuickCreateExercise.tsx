import { useEffect, useState, type FormEvent } from 'react'
import { ApiError } from '../../services/api'
import { exercisesApi } from '../../services/exercises'
import type { ExerciseCategory, ExerciseSummary, MuscleGroup, TrackingMethod } from '../../types/exercise'
import { Button, ErrorText, TextField } from '../ui'
import { Chip } from './controls'
import { buildQuickExercise, defaultTracking, QUICK_CATEGORIES, QUICK_TRACKING, toSummary } from './quickCreate'

/** Three quick answers (name, equipment, muscles) and the exercise is ready to use. */
export function QuickCreateExercise({ initialName, onCreated, onCancel }: {
  initialName: string
  onCreated: (exercise: ExerciseSummary) => void
  onCancel: () => void
}) {
  const [name, setName] = useState(initialName)
  const [category, setCategory] = useState<ExerciseCategory>('dumbbell')
  const [tracking, setTracking] = useState<TrackingMethod>('weight_reps')
  const [muscles, setMuscles] = useState<string[]>([])
  const [groups, setGroups] = useState<MuscleGroup[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    exercisesApi.muscleGroups().then(setGroups, () => setError('Could not load muscle groups'))
  }, [])

  function pickCategory(value: ExerciseCategory) {
    setCategory(value)
    setTracking(defaultTracking(value))
    if (value === 'cardio') setMuscles(['cardio'])
  }

  // Upper body first, then legs, then core; the cardio "muscle" only matters for cardio.
  const regionOrder = { upper: 0, lower: 1, core: 2 }
  const shownGroups = groups
    .filter((g) => g.slug !== 'cardio' || category === 'cardio')
    .sort((a, b) => regionOrder[a.region] - regionOrder[b.region])

  const toggleMuscle = (slug: string) =>
    setMuscles((current) => (current.includes(slug) ? current.filter((m) => m !== slug) : [...current, slug]))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) return setError('Give the exercise a name')
    if (muscles.length === 0) return setError('Pick at least one muscle it works')
    setBusy(true)
    setError(null)
    try {
      const created = await exercisesApi.create(buildQuickExercise({ name, category, muscles, tracking }))
      onCreated(toSummary(created))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the exercise')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <TextField id="quick-name" label="Name" autoFocus required value={name} onChange={(e) => setName(e.target.value)}
        placeholder="e.g. Landmine Press" />

      <fieldset>
        <legend className="mb-2 text-sm text-muted">Equipment</legend>
        <div className="flex flex-wrap gap-2">
          {QUICK_CATEGORIES.map((c) => (
            <Chip key={c.value} active={category === c.value} onClick={() => pickCategory(c.value)}>
              {c.label}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm text-muted">Muscles worked (first one is the main muscle)</legend>
        <div className="flex flex-wrap gap-2">
          {shownGroups.map((g) => (
            <Chip key={g.slug} active={muscles.includes(g.slug)} onClick={() => toggleMuscle(g.slug)}>
              {g.name}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 text-sm text-muted">Track</legend>
        <div className="flex flex-wrap gap-2">
          {QUICK_TRACKING.map((t) => (
            <Chip key={t.value} active={tracking === t.value} onClick={() => setTracking(t.value)}>
              {t.label}
            </Chip>
          ))}
        </div>
      </fieldset>

      {error && <ErrorText>{error}</ErrorText>}
      <div className="space-y-2">
        <Button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create and add'}</Button>
        <button type="button" onClick={onCancel} className="h-11 w-full text-sm text-muted hover:text-neutral-200">
          Back to search
        </button>
      </div>
      <p className="text-xs text-muted">You can add instructions, alternatives and more later in the Exercise library.</p>
    </form>
  )
}
