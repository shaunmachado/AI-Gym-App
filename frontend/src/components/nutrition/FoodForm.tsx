import { type FormEvent, useState } from 'react'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import type { Food, NutrientKey } from '../../types/nutrition'
import { Button, ErrorText, SecondaryButton, TextField } from '../ui'
import { type FoodFormErrors, type FoodFormValues, foodUpdate, validateFood } from './foodValues'
import { type InvalidField, invalidAmong, invalidSummary, useFocusFirstInvalid } from './invalid'
import { NUTRIENT_LABELS, nutrientUnit } from './portion'
import { Segmented } from './Segmented'

const NUTRIENT_KEYS = Object.keys(NUTRIENT_LABELS) as NutrientKey[]
// The three values that the "more than 100 g" check is about.
const MACRO_KEYS: NutrientKey[] = ['protein_g', 'carbs_g', 'fat_g']
const MACROS_ERROR_ID = 'food-macros-error'

// What can fail the checks, in the order of the form.
const TEXT_FIELDS: Record<'name' | 'brand' | 'barcode' | 'serving_size' | 'serving_label', InvalidField> = {
  name: { id: 'food-name', label: 'name' },
  brand: { id: 'food-brand', label: 'brand' },
  barcode: { id: 'food-barcode', label: 'barcode' },
  serving_size: { id: 'food-serving_size', label: 'serving size' },
  serving_label: { id: 'food-serving_label', label: 'serving name' },
}
const NUTRIENT_FIELDS = Object.fromEntries(
  NUTRIENT_KEYS.map((key) => [key, { id: `food-${key}`, label: NUTRIENT_LABELS[key].toLowerCase() }]),
) as Record<NutrientKey, InvalidField>

const invalidFields = (errors: FoodFormErrors): InvalidField[] => [
  ...invalidAmong(TEXT_FIELDS, errors),
  ...invalidAmong(NUTRIENT_FIELDS, errors),
  ...(errors.macros ? [{ id: 'food-protein_g', label: 'protein, carbs and fat together' }] : []),
]

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? (
    <p id={id} className="mt-1 text-sm text-red-300">
      {message}
    </p>
  ) : null
}

/** Create a custom food by hand, or change one of the user's own (`editing`). Values are per 100 g (or 100 ml). */
export function FoodForm({
  initial,
  editing,
  onSaved,
  onCancel,
}: {
  initial: FoodFormValues
  /** The hand-entered food to change. Left out, the form saves a new food. */
  editing?: Food
  onSaved: (food: Food) => void
  onCancel: () => void
}) {
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<FoodFormErrors>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const focusFirstInvalid = useFocusFirstInvalid()
  const summary = invalidSummary(invalidFields(errors))

  const set = <K extends keyof FoodFormValues>(key: K, value: FoodFormValues[K]) => setValues((v) => ({ ...v, [key]: value }))
  const setNutrient = (key: NutrientKey, value: string) =>
    setValues((v) => ({ ...v, per_100: { ...v.per_100, [key]: value } }))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    const result = validateFood(values)
    setErrors(result.errors)
    if (!result.body) {
      // The field that failed can be far above the button: go to it, and say so next to the button.
      focusFirstInvalid(invalidFields(result.errors))
      return
    }
    setSaving(true)
    setError('')
    try {
      const body = result.body
      onSaved(editing ? await nutritionApi.updateFood(editing.id, foodUpdate(body)) : await nutritionApi.createFood(body))
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the food')
      setSaving(false)
    }
  }

  const unit = values.basis
  const field = (key: 'name' | 'brand' | 'barcode' | 'serving_size' | 'serving_label', label: string, extra = {}) => (
    <div>
      <TextField
        id={`food-${key}`}
        label={label}
        value={values[key]}
        onChange={(event) => set(key, event.target.value)}
        aria-invalid={!!errors[key]}
        aria-describedby={errors[key] ? `food-${key}-error` : undefined}
        {...extra}
      />
      <FieldError id={`food-${key}-error`} message={errors[key]} />
    </div>
  )

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {field('name', 'Name', { autoComplete: 'off', maxLength: 300 })}
      {field('brand', 'Brand (optional)', { autoComplete: 'off' })}
      {field('barcode', 'Barcode (optional)', { inputMode: 'numeric', autoComplete: 'off' })}

      <div>
        <span className="mb-1.5 block text-sm text-muted">Nutrition facts are per</span>
        <Segmented
          label="Nutrition basis"
          value={values.basis}
          options={[
            { value: 'g', label: '100 g' },
            { value: 'ml', label: '100 ml' },
          ]}
          onChange={(basis) => set('basis', basis)}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        {field('serving_size', `Serving size (${unit}, optional)`, { inputMode: 'decimal' })}
        {field('serving_label', 'Serving name (optional)', { placeholder: 'e.g. 1 bar' })}
      </div>

      <fieldset className="space-y-3">
        <legend className="mb-2 font-semibold">Per 100 {unit}</legend>
        <div className="grid grid-cols-2 gap-3">
          {NUTRIENT_KEYS.map((key) => {
            // The message about protein, carbs and fat together belongs to each of those three fields.
            const macros = !!errors.macros && MACRO_KEYS.includes(key)
            return (
              <div key={key}>
                <TextField
                  id={`food-${key}`}
                  label={`${NUTRIENT_LABELS[key]} (${nutrientUnit(key)})${key === 'energy_kcal' ? '' : ', optional'}`}
                  inputMode="decimal"
                  value={values.per_100[key]}
                  onChange={(event) => setNutrient(key, event.target.value)}
                  aria-invalid={!!errors[key] || macros}
                  aria-describedby={[errors[key] && `food-${key}-error`, macros && MACROS_ERROR_ID].filter(Boolean).join(' ') || undefined}
                />
                <FieldError id={`food-${key}-error`} message={errors[key]} />
              </div>
            )
          })}
        </div>
        {errors.macros && (
          <p id={MACROS_ERROR_ID} className="text-sm text-red-300">
            {errors.macros}
          </p>
        )}
      </fieldset>

      {error && <ErrorText>{error}</ErrorText>}
      {summary && <ErrorText>{summary}</ErrorText>}
      <div className="flex gap-3">
        <SecondaryButton type="button" onClick={onCancel} className="h-12 flex-1">
          Cancel
        </SecondaryButton>
        <Button type="submit" disabled={saving} className="flex-[2]">
          {saving ? 'Saving…' : editing ? 'Save changes' : 'Save food'}
        </Button>
      </div>
    </form>
  )
}
