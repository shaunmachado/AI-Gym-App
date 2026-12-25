import { BookmarkPlus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import type { MealType, SavedMeal } from '../../../types/nutrition'
import { Button, ErrorText, SecondaryButton, Sheet, TextField } from '../../ui'
import { libraryUrl } from './links'

/** "Breakfast, Dec 20": says what was saved until the user gives the meal a name of their own. */
function suggestedName(mealLabel: string, date: string) {
  const [y, m, d] = date.split('-').map(Number)
  return `${mealLabel}, ${new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}

/** "Save as meal" on a meal card of the day view: asks for a name, then saves what is logged
 * in that meal slot on that day as a reusable saved meal. */
export function SaveAsMealButton({ date, meal, mealLabel }: { date: string; meal: MealType; mealLabel: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-medium text-muted hover:text-neutral-100"
      >
        <BookmarkPlus size={16} aria-hidden /> Save as meal
      </button>
      {open && <SaveAsMealSheet date={date} meal={meal} mealLabel={mealLabel} onClose={() => setOpen(false)} />}
    </>
  )
}

function SaveAsMealSheet({ date, meal, mealLabel, onClose }: { date: string; meal: MealType; mealLabel: string; onClose: () => void }) {
  const [name, setName] = useState(() => suggestedName(mealLabel, date))
  const [nameError, setNameError] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<SavedMeal | null>(null)

  async function save() {
    if (saving) return
    setNameError(name.trim() ? '' : 'Enter a name.')
    if (!name.trim()) return
    setSaving(true)
    setError('')
    try {
      setSaved(await nutritionApi.saveMealFromLog({ name: name.trim(), eaten_on: date, meal }))
    } catch (err) {
      // A 422 here means nothing in the slot can be logged again; the API says so in its own words.
      setError(err instanceof ApiError ? err.message : 'Could not save the meal')
      setSaving(false)
    }
  }

  return (
    <Sheet title={`Save ${mealLabel.toLowerCase()} as a meal`} onClose={onClose}>
      {saved ? (
        <div className="space-y-4">
          <p role="status" className="text-neutral-200">
            Saved “{saved.name}” with {saved.items.length} {saved.items.length === 1 ? 'item' : 'items'}. To eat it again, choose
            Saved meals when you add food.
          </p>
          <Link
            to={libraryUrl('meals')}
            className="flex h-12 items-center justify-center rounded-xl border border-line text-sm font-medium text-neutral-200
              hover:border-neutral-500"
          >
            See your saved meals
          </Link>
          <Button onClick={onClose}>Done</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Everything logged under {mealLabel.toLowerCase()} on this day is saved as one meal that you can add again in one go.
          </p>
          <div>
            <TextField
              id={`save-meal-name-${meal}`}
              label="Name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onFocus={(event) => event.target.select()}
              autoComplete="off"
              maxLength={200}
              aria-invalid={!!nameError}
              aria-describedby={nameError ? `save-meal-name-${meal}-error` : undefined}
            />
            {nameError && (
              <p id={`save-meal-name-${meal}-error`} className="mt-1 text-sm text-red-300">
                {nameError}
              </p>
            )}
          </div>
          {error && <ErrorText>{error}</ErrorText>}
          <div className="flex gap-3">
            <SecondaryButton onClick={onClose} className="h-12 flex-1">
              Cancel
            </SecondaryButton>
            <Button onClick={save} disabled={saving} className="flex-[2]">
              {saving ? 'Saving…' : 'Save meal'}
            </Button>
          </div>
        </div>
      )}
    </Sheet>
  )
}
