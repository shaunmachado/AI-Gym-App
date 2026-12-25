import { useState } from 'react'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import type { LogEntry, MealType } from '../../types/nutrition'
import { Button, ErrorText, SecondaryButton, Sheet } from '../ui'
import { MEALS, parseQuantity, portionAmount, scaleNutrients } from './portion'
import { PortionPicker, type PortionValue } from './PortionPicker'
import { Segmented } from './Segmented'

/** Change an entry's portion or meal; the preview scales the entry's own per-100 snapshot, like the API does. */
export function EditEntrySheet({
  entry,
  onClose,
  onSaved,
  onDelete,
}: {
  entry: LogEntry
  onClose: () => void
  onSaved: () => void
  onDelete: () => void
}) {
  const [portion, setPortion] = useState<PortionValue>({ quantity: String(entry.quantity), unit: entry.unit })
  const [meal, setMeal] = useState<MealType>(entry.meal)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const food = { basis: entry.basis, serving_size: entry.serving_size }
  const quantity = parseQuantity(portion.quantity)
  const valid = quantity != null && portionAmount(food, quantity, portion.unit) != null

  async function save() {
    if (quantity == null) return
    setSaving(true)
    setError('')
    try {
      await nutritionApi.updateEntry(entry.id, { quantity, unit: portion.unit, meal })
      onSaved()
    } catch (err) {
      // The entry is already gone (deleted on another device): close and let the day reload without it.
      if (err instanceof ApiError && err.status === 404) return onSaved()
      setError(err instanceof ApiError ? err.message : 'Could not save the change')
      setSaving(false)
    }
  }

  return (
    <Sheet title={`Edit ${entry.food_name}`} onClose={onClose}>
      <div className="space-y-5">
        {entry.brand && <p className="-mt-2 text-sm text-muted">{entry.brand}</p>}
        <PortionPicker
          food={food}
          value={portion}
          onChange={setPortion}
          preview={(amount) => scaleNutrients(entry.per_100, amount)}
        />
        <Segmented label="Meal" value={meal} options={MEALS} onChange={setMeal} />
        {error && <ErrorText>{error}</ErrorText>}
        <Button onClick={save} disabled={!valid || saving}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
        <SecondaryButton onClick={onDelete} className="h-12 w-full text-red-300">
          Delete entry
        </SecondaryButton>
      </div>
    </Sheet>
  )
}
