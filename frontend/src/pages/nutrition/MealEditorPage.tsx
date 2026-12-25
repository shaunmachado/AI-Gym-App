import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { ConfirmSheet } from '../../components/nutrition/ConfirmSheet'
import { type InvalidField, invalidAmong, invalidSummary, useFocusFirstInvalid } from '../../components/nutrition/invalid'
import { useEditorDraft } from '../../components/nutrition/library/editorDraft'
import { DraftNotice, EditorHeader, EditorNotFound, FieldError } from '../../components/nutrition/library/EditorParts'
import { nullWhenMissing, useLeaveEditor } from '../../components/nutrition/library/editorNav'
import { shortName } from '../../components/nutrition/library/foodLabel'
import { NutrientPreview } from '../../components/nutrition/library/NutrientPreview'
import { PortionListEditor } from '../../components/nutrition/library/PortionListEditor'
import {
  type PortionRow,
  blocksSave,
  draftFromItem,
  draftRows,
  draftTotals,
  draftsFromRows,
  foodsToCheck,
  isPortionRows,
  itemProblem,
  portionListId,
  toPortionsIn,
} from '../../components/nutrition/library/portions'
import { useLoad } from '../../components/progress/useLoad'
import { Button, Card, ErrorText, SecondaryButton, TextField } from '../../components/ui'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import type { SavedMeal } from '../../types/nutrition'

type Errors = Partial<Record<'name' | 'items', string>>

// What can stop a save, in the order of the screen: where the focus goes, and what the summary calls it.
const INVALID: Record<keyof Errors, InvalidField> = {
  name: { id: 'meal-name', label: 'name' },
  items: { id: portionListId('meal'), label: 'items' },
}

/** Create a saved meal (/nutrition/meals/new) or edit one (/nutrition/meals/:mealId). */
export default function MealEditorPage() {
  const { mealId } = useParams()
  return (
    <div className="space-y-4">
      <EditorHeader title={mealId === undefined ? 'New meal' : 'Edit meal'} tab="meals" backLabel="Back to saved meals" />
      {mealId === undefined ? <MealForm /> : <StoredMeal key={mealId} id={mealId} />}
    </div>
  )
}

/** Which of the foods that need checking (`foodsToCheck`) were deleted. The API says that an item cannot
 * be logged, not why. A deleted food is not found any more, so asking for the food tells: without this a
 * deleted food that also lost its unit would be shown as something to fix, and count once it was "fixed",
 * while the API keeps skipping it. When asking fails, what the food itself shows is the best that is known. */
async function deletedFoods(savedMeal: SavedMeal): Promise<number[]> {
  const found = await Promise.all(
    foodsToCheck(savedMeal.items).map((foodId) =>
      nutritionApi.food(foodId).then(
        () => [],
        (err) => (err instanceof ApiError && err.status === 404 ? [foodId] : []),
      ),
    ),
  )
  return found.flat()
}

function StoredMeal({ id }: { id: string }) {
  const mealId = /^\d+$/.test(id) ? Number(id) : null
  const load = useCallback(async () => {
    const savedMeal = mealId == null ? null : await nutritionApi.savedMeal(mealId).catch(nullWhenMissing)
    return savedMeal && { savedMeal, deleted: await deletedFoods(savedMeal) }
  }, [mealId])
  const { data, error, loading } = useLoad(id, load)

  if (error) return <ErrorText>{error}</ErrorText>
  if (loading) return <p className="text-muted">Loading…</p>
  if (!data) {
    return <EditorNotFound message="This meal was not found. It may have been deleted." tab="meals" backText="Go to your saved meals" />
  }
  return <MealForm savedMeal={data.savedMeal} deleted={data.deleted} />
}

interface MealFormProps {
  savedMeal?: SavedMeal
  /** Foods of the meal that are known to be deleted (`deletedFoods`). */
  deleted?: number[]
}

/** The form as a text field and rows: what is kept while it is not saved (editorDraft.ts). */
interface MealFormValues {
  name: string
  rows: PortionRow[]
}

const isFormValues = (value: unknown): value is MealFormValues => {
  const form = value as Partial<MealFormValues> | null
  return typeof form?.name === 'string' && isPortionRows(form.rows)
}

/** The form as the editor shows it when nothing was kept: the meal, or an empty form. */
const startValues = ({ savedMeal, deleted = [] }: MealFormProps): MealFormValues => ({
  name: savedMeal?.name ?? '',
  // An item is marked as deleted when nothing else explains why it cannot be logged, or when its food was asked for and is not there.
  rows: draftRows(
    (savedMeal?.items ?? []).map((item) =>
      draftFromItem(item, itemProblem(item) === 'archived' || (!item.available && item.food != null && deleted.includes(item.food.id))),
    ),
  ),
})

function MealForm(props: MealFormProps) {
  // "Start over" and "Discard changes" give a new copy of the form, which finds nothing kept.
  const [copy, setCopy] = useState(0)
  return <MealFields key={copy} {...props} onDiscard={() => setCopy((current) => current + 1)} />
}

function MealFields({ onDiscard, ...props }: MealFormProps & { onDiscard: () => void }) {
  const { savedMeal } = props
  const leave = useLeaveEditor('meals')
  const draft = useEditorDraft(`meal:${savedMeal?.id ?? 'new'}`, savedMeal?.updated_at ?? null, isFormValues)
  const [start] = useState(() => startValues(props))
  const [startJson] = useState(() => JSON.stringify(start))
  const opened = draft.kept ?? start
  const [name, setName] = useState(opened.name)
  const [drafts, setDrafts] = useState(() => draftsFromRows(opened.rows))
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const focusFirstInvalid = useFocusFirstInvalid()
  const summary = invalidSummary(invalidAmong(INVALID, errors))

  // Whatever differs from what the editor started with is kept until it is saved, deleted or given up.
  const formJson = JSON.stringify({ name, rows: draftRows(drafts) } satisfies MealFormValues)
  useEffect(() => {
    draft.keep(formJson === startJson ? null : formJson)
  }, [draft, formJson, startJson])

  async function save() {
    if (saving) return
    const next: Errors = {}
    if (!name.trim()) next.name = 'Enter a name.'
    if (drafts.length === 0) next.items = 'Add at least one food.'
    else if (drafts.some((draft) => blocksSave(draft, 'meal'))) next.items = 'Change or remove the marked items before saving.'
    setErrors(next)
    // What is wrong can be above the Save button, off the screen on a phone: go to it, and say so next to the button.
    focusFirstInvalid(invalidAmong(INVALID, next))
    if (Object.keys(next).length) return

    // PUT replaces the name and the whole list, so the full list goes along every time.
    const body = { name: name.trim(), items: toPortionsIn(drafts) }
    setSaving(true)
    setError('')
    try {
      await (savedMeal ? nutritionApi.updateSavedMeal(savedMeal.id, body) : nutritionApi.createSavedMeal(body))
      draft.forget()
      leave()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the meal')
      setSaving(false)
    }
  }

  return (
    <>
      {draft.kept && (
        <DraftNotice
          text={savedMeal ? 'Your changes to this meal were not saved yet. They are back.' : 'This is the meal you had not saved yet.'}
          discardLabel={savedMeal ? 'Discard changes' : 'Start over'}
          onDiscard={() => {
            draft.forget()
            onDiscard()
          }}
        />
      )}
      <Card>
        <TextField
          id="meal-name"
          label="Name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoComplete="off"
          maxLength={200}
          aria-invalid={!!errors.name}
          aria-describedby={errors.name ? 'meal-name-error' : undefined}
        />
        <FieldError id="meal-name-error" message={errors.name} />
      </Card>

      <Card>
        <PortionListEditor
          kind="meal"
          drafts={drafts}
          onChange={(next) => {
            setDrafts(next)
            setErrors((current) => ({ ...current, items: undefined }))
          }}
          error={errors.items}
        />
      </Card>

      <Card>
        <NutrientPreview label="Meal total" nutrients={draftTotals(drafts, 'meal')} />
      </Card>

      {error && <ErrorText>{error}</ErrorText>}
      {summary && <ErrorText>{summary}</ErrorText>}
      <Button onClick={save} disabled={saving}>
        {saving ? 'Saving…' : 'Save meal'}
      </Button>
      {savedMeal && (
        <SecondaryButton onClick={() => setDeleting(true)} disabled={saving} className="h-12 w-full text-red-300">
          Delete meal
        </SecondaryButton>
      )}

      {savedMeal && deleting && (
        <ConfirmSheet
          title="Delete meal?"
          message={`Delete ${shortName(savedMeal.name)}? Diary entries you already logged from it are kept.`}
          confirmLabel="Delete"
          onConfirm={async () => {
            // A meal that is already gone (deleted on another device) counts as deleted.
            await nutritionApi.deleteSavedMeal(savedMeal.id).catch(nullWhenMissing)
            draft.forget()
            leave()
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  )
}
