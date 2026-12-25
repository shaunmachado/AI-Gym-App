import { type FormEvent, useState } from 'react'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import type { Targets } from '../../types/nutrition'
import { Button, ErrorText, Sheet, TextField } from '../ui'

const FIELDS = [
  { key: 'energy_kcal', label: 'Calories (kcal)', min: 500, max: 10000 },
  { key: 'protein_g', label: 'Protein (g)', min: 0, max: 1000 },
  { key: 'carbs_g', label: 'Carbs (g)', min: 0, max: 2000 },
  { key: 'fat_g', label: 'Fat (g)', min: 0, max: 1000 },
] as const

type Key = (typeof FIELDS)[number]['key']

/** Set daily calorie and macro targets. A blank field clears that target. */
export function TargetsSheet({ targets, onClose, onSaved }: { targets: Targets; onClose: () => void; onSaved: () => void }) {
  const [values, setValues] = useState<Record<Key, string>>(
    () => Object.fromEntries(FIELDS.map(({ key }) => [key, targets[key] == null ? '' : String(targets[key])])) as Record<Key, string>,
  )
  const [errors, setErrors] = useState<Partial<Record<Key, string>>>({})
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const next: Partial<Record<Key, string>> = {}
    const body: Targets = { energy_kcal: null, protein_g: null, carbs_g: null, fat_g: null }
    for (const { key, min, max } of FIELDS) {
      const text = values[key].trim()
      if (!text) continue
      const number = Number(text)
      if (!Number.isInteger(number) || number < min || number > max) next[key] = `Enter a whole number from ${min} to ${max}.`
      else body[key] = number
    }
    setErrors(next)
    if (Object.keys(next).length) return
    setSaving(true)
    setError('')
    try {
      await nutritionApi.setTargets(body)
      onSaved()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your targets')
      setSaving(false)
    }
  }

  return (
    <Sheet title="Daily targets" onClose={onClose}>
      <form onSubmit={submit} noValidate className="space-y-4">
        {FIELDS.map(({ key, label }) => (
          <div key={key}>
            <TextField
              id={`target-${key}`}
              label={label}
              inputMode="numeric"
              value={values[key]}
              onChange={(event) => setValues((v) => ({ ...v, [key]: event.target.value }))}
              aria-invalid={!!errors[key]}
            />
            {errors[key] && <p className="mt-1 text-sm text-red-300">{errors[key]}</p>}
          </div>
        ))}
        <p className="text-sm text-muted">Leave a field empty to have no target for it.</p>
        {error && <ErrorText>{error}</ErrorText>}
        <Button type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save targets'}
        </Button>
      </form>
    </Sheet>
  )
}
