import { BookmarkPlus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import type { LogEntry, MealType, SavedMeal } from '../../../types/nutrition'
import { Button, ErrorText, SecondaryButton, Sheet, TextField } from '../../ui'
import { shortName } from './foodLabel'
import { FROM_DAY, libraryUrl } from './links'

/** "Breakfast, Dec 20": says what was saved until the user gives the meal a name of their own. */
function suggestedName(mealLabel: string, date: string) {
  const [y, m, d] = date.split('-').map(Number)
  return `${mealLabel}, ${new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}

/** The entries of the slot that are not in the meal saved from it. The API leaves out an entry whose
 * food was deleted or whose portion no longer fits its food, and does not say which: an item is the
 * entry's food and portion, so the entries that are left after pairing them up are the ones left out. */
function entriesLeftOut(entries: LogEntry[], saved: SavedMeal): LogEntry[] {
  const key = (foodId: number | null, quantity: number, unit: string) => `${foodId}|${Number(quantity)}|${unit}`
  const kept = new Map<string, number>()
  for (const item of saved.items) {
    const itemKey = key(item.food_id, item.quantity, item.unit)
    kept.set(itemKey, (kept.get(itemKey) ?? 0) + 1)
  }
  return entries.filter((entry) => {
    const entryKey = key(entry.food_id, entry.quantity, entry.unit)
    const left = kept.get(entryKey) ?? 0
    if (left > 0) kept.set(entryKey, left - 1)
    return left === 0
  })
}

/** "1 entry was left out because …: Hummus." Empty when the saved meal has every entry of the slot. */
function leftOutText(entries: LogEntry[], saved: SavedMeal): string {
  const count = entries.length - saved.items.length
  if (count <= 0) return ''
  const missing = entriesLeftOut(entries, saved)
  // The names are given when the pairing accounts for exactly the entries that are missing.
  const names = missing.length === count ? `: ${missing.map((entry) => shortName(entry.food_name)).join(', ')}` : ''
  return count === 1
    ? `1 entry was left out because its food was deleted or its portion no longer fits the food${names}.`
    : `${count} entries were left out because their food was deleted or their portion no longer fits the food${names}.`
}

/** "Save as meal" on a meal card of the day view: asks for a name, then saves what is logged
 * in that meal slot on that day as a reusable saved meal. */
export function SaveAsMealButton({
  date,
  meal,
  mealLabel,
  entries,
}: {
  date: string
  meal: MealType
  mealLabel: string
  /** What is logged in the slot, to say what a saved meal left out. */
  entries: LogEntry[]
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        // Every meal card has this button: its name says which meal, and still starts with the words on it.
        aria-label={`Save as meal: ${mealLabel.toLowerCase()}`}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-medium text-muted hover:text-neutral-100"
      >
        <BookmarkPlus size={16} aria-hidden /> Save as meal
      </button>
      {open && <SaveAsMealSheet date={date} meal={meal} mealLabel={mealLabel} entries={entries} onClose={() => setOpen(false)} />}
    </>
  )
}

function SaveAsMealSheet({
  date,
  meal,
  mealLabel,
  entries,
  onClose,
}: {
  date: string
  meal: MealType
  mealLabel: string
  entries: LogEntry[]
  onClose: () => void
}) {
  const [name, setName] = useState(() => suggestedName(mealLabel, date))
  const [nameError, setNameError] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<SavedMeal | null>(null)
  const leftOut = saved ? leftOutText(entries, saved) : ''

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
          <p role="status" className="break-words text-neutral-200">
            Saved “{saved.name}” with {saved.items.length} {saved.items.length === 1 ? 'item' : 'items'}. {leftOut && `${leftOut} `}To
            eat it again, choose Saved meals when you add food.
          </p>
          <Link
            to={libraryUrl('meals')}
            state={FROM_DAY}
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
            What is logged under {mealLabel.toLowerCase()} on this day is saved as one meal that you can add again in one go. An
            entry that cannot be logged again, because its food was deleted or changed, is left out.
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
