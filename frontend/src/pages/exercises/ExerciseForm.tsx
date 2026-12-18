import { ArrowLeft, Plus, X } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ExercisePicker } from '../../components/ExercisePicker'
import { Chip, SelectField, TextAreaField } from '../../components/exercises/controls'
import { Button, Card, ErrorText, SecondaryButton, TextField } from '../../components/ui'
import { ApiError } from '../../services/api'
import { exercisesApi, labelize } from '../../services/exercises'
import type { Exercise, ExerciseInput, ExerciseSummary, MuscleGroup } from '../../types/exercise'
import { CATEGORIES, DIFFICULTIES, MECHANICS, MOVEMENT_PATTERNS, TRACKING_LABELS, TRACKING_METHODS } from './options'

const EMPTY: ExerciseInput = {
  name: '',
  category: 'barbell',
  movement_pattern: 'horizontal_push',
  mechanics: 'compound',
  difficulty: 'beginner',
  tracking_method: 'weight_reps',
  equipment: [],
  instructions: null,
  primary_muscles: [],
  secondary_muscles: [],
  alternative_ids: [],
}

function inputFrom(exercise: Exercise): ExerciseInput {
  return {
    name: exercise.name,
    category: exercise.category,
    movement_pattern: exercise.movement_pattern,
    mechanics: exercise.mechanics,
    difficulty: exercise.difficulty,
    tracking_method: exercise.tracking_method,
    equipment: exercise.equipment,
    instructions: exercise.instructions,
    primary_muscles: exercise.primary_muscles,
    secondary_muscles: exercise.secondary_muscles,
    alternative_ids: exercise.alternatives.map((a) => a.id),
  }
}

type Role = 'primary' | 'secondary'

/** Create (no `existing`) or edit a custom exercise. */
function ExerciseEditor({ existing }: { existing?: Exercise }) {
  const navigate = useNavigate()
  const [form, setForm] = useState<ExerciseInput>(() => (existing ? inputFrom(existing) : EMPTY))
  const [equipmentText, setEquipmentText] = useState(() => (existing?.equipment ?? []).join(', '))
  const [alternatives, setAlternatives] = useState<ExerciseSummary[]>(existing?.alternatives ?? [])
  const [muscles, setMuscles] = useState<MuscleGroup[]>([])
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    exercisesApi.muscleGroups().then(setMuscles).catch(() => setError('Could not load muscle groups'))
  }, [])

  const set = <K extends keyof ExerciseInput>(key: K, value: ExerciseInput[K]) => setForm((f) => ({ ...f, [key]: value }))

  /** Tapping a muscle cycles it: not used -> primary -> secondary -> not used. */
  function roleOf(slug: string): Role | null {
    if (form.primary_muscles.includes(slug)) return 'primary'
    if (form.secondary_muscles.includes(slug)) return 'secondary'
    return null
  }
  function cycleMuscle(slug: string) {
    const role = roleOf(slug)
    setForm((f) => {
      const primary = f.primary_muscles.filter((m) => m !== slug)
      const secondary = f.secondary_muscles.filter((m) => m !== slug)
      if (role === null) primary.push(slug)
      if (role === 'primary') secondary.push(slug)
      return { ...f, primary_muscles: primary, secondary_muscles: secondary }
    })
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!form.name.trim()) return setError('Give the exercise a name')
    if (form.primary_muscles.length === 0) return setError('Pick at least one primary muscle')
    const body: ExerciseInput = {
      ...form,
      name: form.name.trim(),
      equipment: equipmentText.split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
      instructions: form.instructions?.trim() || null,
      alternative_ids: alternatives.map((a) => a.id),
    }
    setBusy(true)
    setError(null)
    try {
      const saved = existing ? await exercisesApi.update(existing.id, body) : await exercisesApi.create(body)
      navigate(`/exercises/${saved.id}`, { replace: true })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the exercise')
      setBusy(false)
    }
  }

  const regions = ['upper', 'lower', 'core'] as const

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <button type="button" onClick={() => navigate(-1)} className="flex items-center gap-1 text-sm text-muted hover:text-neutral-100">
        <ArrowLeft size={16} aria-hidden /> Back
      </button>
      <h1 className="text-2xl font-bold">{existing ? 'Edit exercise' : 'New exercise'}</h1>

      <Card className="space-y-4">
        <TextField id="ex-name" label="Name" maxLength={120} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="e.g. Landmine Press" />
        <div className="grid grid-cols-2 gap-3">
          <SelectField id="ex-category" label="Equipment type" value={form.category} onChange={(e) => set('category', e.target.value as ExerciseInput['category'])}>
            {CATEGORIES.map((c) => <option key={c} value={c}>{labelize(c)}</option>)}
          </SelectField>
          <SelectField id="ex-difficulty" label="Difficulty" value={form.difficulty} onChange={(e) => set('difficulty', e.target.value as ExerciseInput['difficulty'])}>
            {DIFFICULTIES.map((d) => <option key={d} value={d}>{labelize(d)}</option>)}
          </SelectField>
        </div>
        <SelectField id="ex-pattern" label="Movement pattern" value={form.movement_pattern} onChange={(e) => set('movement_pattern', e.target.value as ExerciseInput['movement_pattern'])}>
          {MOVEMENT_PATTERNS.map((p) => <option key={p} value={p}>{labelize(p)}</option>)}
        </SelectField>
        <div role="group" aria-label="Type">
          <span className="mb-1.5 block text-sm text-muted">Type</span>
          <div className="flex gap-2">
            {MECHANICS.map((m) => (
              <Chip key={m} active={form.mechanics === m} onClick={() => set('mechanics', m)}>{labelize(m)}</Chip>
            ))}
          </div>
        </div>
        <SelectField id="ex-tracking" label="Tracking method" value={form.tracking_method} onChange={(e) => set('tracking_method', e.target.value as ExerciseInput['tracking_method'])}>
          {TRACKING_METHODS.map((t) => <option key={t} value={t}>{TRACKING_LABELS[t]}</option>)}
        </SelectField>
        <TextField id="ex-equipment" label="Equipment (comma separated)" value={equipmentText} onChange={(e) => setEquipmentText(e.target.value)} placeholder="e.g. barbell, landmine" />
      </Card>

      <Card>
        <h2 className="font-semibold">Muscles</h2>
        <p className="mb-3 text-sm text-muted">Tap once for primary, twice for secondary, again to clear.</p>
        <div className="space-y-3">
          {regions.map((region) => (
            <div key={region}>
              <p className="mb-1.5 text-xs text-muted uppercase">{labelize(region)}</p>
              <div className="flex flex-wrap gap-2">
                {muscles.filter((m) => m.region === region).map((m) => {
                  const role = roleOf(m.slug)
                  return (
                    <button
                      key={m.slug}
                      type="button"
                      aria-label={`${m.name}: ${role ?? 'not used'}`}
                      onClick={() => cycleMuscle(m.slug)}
                      className={`rounded-full border px-3.5 py-2 text-sm transition ${
                        role === 'primary'
                          ? 'border-accent bg-accent text-black'
                          : role === 'secondary'
                            ? 'border-accent bg-accent/15 text-accent'
                            : 'border-line text-neutral-300 hover:border-neutral-500'
                      }`}
                    >
                      {m.name}
                      {role && <span className="ml-1.5 text-[11px] opacity-80">{role === 'primary' ? '1°' : '2°'}</span>}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <TextAreaField
          id="ex-instructions"
          label="Instructions"
          maxLength={5000}
          value={form.instructions ?? ''}
          onChange={(e) => set('instructions', e.target.value)}
          placeholder="Setup, cues, range of motion"
        />
      </Card>

      <Card>
        <h2 className="mb-2 font-semibold">Alternatives</h2>
        {alternatives.length > 0 && (
          <ul className="mb-3 divide-y divide-line">
            {alternatives.map((alt) => (
              <li key={alt.id} className="flex items-center justify-between py-2 text-sm">
                {alt.name}
                <button
                  type="button"
                  aria-label={`Remove ${alt.name}`}
                  onClick={() => setAlternatives((list) => list.filter((a) => a.id !== alt.id))}
                  className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-neutral-100"
                >
                  <X size={16} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <SecondaryButton type="button" onClick={() => setPicking(true)} className="flex w-full items-center justify-center gap-1.5">
          <Plus size={16} aria-hidden /> Add alternative
        </SecondaryButton>
      </Card>

      {error && <ErrorText>{error}</ErrorText>}
      <Button type="submit" disabled={busy}>{busy ? 'Saving…' : existing ? 'Save changes' : 'Create exercise'}</Button>

      {picking && (
        <ExercisePicker
          title="Add alternative"
          onClose={() => setPicking(false)}
          onSelect={(picked) => {
            if (picked.id !== existing?.id && !alternatives.some((a) => a.id === picked.id)) {
              setAlternatives((list) => [...list, picked])
            }
            setPicking(false)
          }}
        />
      )}
    </form>
  )
}

export function NewExercisePage() {
  return <ExerciseEditor />
}

export function EditExercisePage() {
  const id = Number(useParams().id)
  const [loaded, setLoaded] = useState<{ id: number; exercise: Exercise | null; error: string | null } | null>(null)

  useEffect(() => {
    let cancelled = false
    exercisesApi
      .get(id)
      .then((exercise) => !cancelled && setLoaded({ id, exercise, error: null }))
      .catch(() => !cancelled && setLoaded({ id, exercise: null, error: 'Exercise not found' }))
    return () => {
      cancelled = true
    }
  }, [id])

  if (!loaded || loaded.id !== id) return <p className="text-sm text-muted">Loading…</p>
  if (!loaded.exercise || !loaded.exercise.is_custom) {
    return (
      <div className="space-y-4">
        <ErrorText>{loaded.error ?? 'Library exercises cannot be edited. Create a custom exercise instead.'}</ErrorText>
        <Link to="/exercises/new" className="text-sm text-accent hover:underline">Create a custom exercise</Link>
      </div>
    )
  }
  return <ExerciseEditor key={loaded.exercise.id} existing={loaded.exercise} />
}
