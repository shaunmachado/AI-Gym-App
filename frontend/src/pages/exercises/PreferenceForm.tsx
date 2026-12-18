import { Check } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Chip, SelectField, TextAreaField } from '../../components/exercises/controls'
import { Button, ErrorText, TextField } from '../../components/ui'
import { ApiError } from '../../services/api'
import { exercisesApi } from '../../services/exercises'
import type { ExercisePreference, PreferenceStatus } from '../../types/exercise'
import { STATUS_LABELS } from './options'
import { buildPreference, type Draft, draftFrom } from './preference'

/** The user's preference and progression parameters for one exercise. */
export function PreferenceForm({ exerciseId, initial, defaultUnit }: {
  exerciseId: number
  initial: ExercisePreference
  defaultUnit: 'kg' | 'lb'
}) {
  const [status, setStatus] = useState<PreferenceStatus>(initial.status)
  const [draft, setDraft] = useState<Draft>(() => draftFrom(initial))
  const [unit, setUnit] = useState<'kg' | 'lb'>(initial.weight_unit ?? defaultUnit)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)

  const field = (name: keyof Draft) => ({
    value: draft[name],
    onChange: (e: { target: { value: string } }) => {
      setDraft((d) => ({ ...d, [name]: e.target.value }))
      setSaved(false)
    },
  })

  async function submit(event: FormEvent) {
    event.preventDefault()
    const body = buildPreference(status, draft, unit)
    if (typeof body === 'string') {
      setError(body)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await exercisesApi.setPreference(exerciseId, body)
      setDraft(draftFrom(result))
      setSaved(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your settings')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <div role="group" aria-label="Preference" className="flex gap-2">
        {(Object.keys(STATUS_LABELS) as PreferenceStatus[]).map((s) => (
          <Chip key={s} active={status === s} onClick={() => { setStatus(s); setSaved(false) }}>
            {STATUS_LABELS[s]}
          </Chip>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <TextField id="pref-sets" label="Target sets" inputMode="numeric" placeholder="e.g. 3" {...field('target_sets')} />
        <TextField id="pref-rest" label="Rest (seconds)" inputMode="numeric" placeholder="e.g. 120" {...field('rest_seconds')} />
        <TextField id="pref-rep-min" label="Min reps" inputMode="numeric" placeholder="e.g. 8" {...field('rep_min')} />
        <TextField id="pref-rep-max" label="Max reps" inputMode="numeric" placeholder="e.g. 12" {...field('rep_max')} />
        <TextField id="pref-increment" label="Weight increment" inputMode="decimal" placeholder="e.g. 2.5" {...field('weight_increment')} />
        <SelectField id="pref-unit" label="Unit" value={unit} onChange={(e) => { setUnit(e.target.value as 'kg' | 'lb'); setSaved(false) }}>
          <option value="kg">kg</option>
          <option value="lb">lb</option>
        </SelectField>
      </div>
      <TextAreaField id="pref-notes" label="Notes" rows={2} placeholder="Cues, setup, seat height…" maxLength={2000} {...field('notes')} />
      {error && <ErrorText>{error}</ErrorText>}
      <Button type="submit" disabled={busy}>
        {busy ? 'Saving…' : saved ? (
          <span className="flex items-center justify-center gap-1.5"><Check size={18} aria-hidden /> Saved</span>
        ) : 'Save settings'}
      </Button>
    </form>
  )
}
