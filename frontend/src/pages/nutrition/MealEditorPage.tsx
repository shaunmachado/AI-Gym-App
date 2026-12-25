import { useCallback, useState } from 'react'
import { useParams } from 'react-router'
import { ConfirmSheet } from '../../components/nutrition/ConfirmSheet'
import { EditorHeader, EditorNotFound, FieldError } from '../../components/nutrition/library/EditorParts'
import { nullWhenMissing, useLeaveEditor } from '../../components/nutrition/library/editorNav'
import { NutrientPreview } from '../../components/nutrition/library/NutrientPreview'
import { PortionListEditor } from '../../components/nutrition/library/PortionListEditor'
import {
  blocksSave,
  draftFromItem,
  draftTotals,
  itemProblem,
  toPortionsIn,
} from '../../components/nutrition/library/portions'
import { useLoad } from '../../components/progress/useLoad'
import { Button, Card, ErrorText, SecondaryButton, TextField } from '../../components/ui'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import type { SavedMeal } from '../../types/nutrition'

type Errors = Partial<Record<'name' | 'items', string>>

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

function StoredMeal({ id }: { id: string }) {
  const mealId = /^\d+$/.test(id) ? Number(id) : null
  const load = useCallback(
    () => (mealId == null ? Promise.resolve(null) : nutritionApi.savedMeal(mealId).catch(nullWhenMissing)),
    [mealId],
  )
  const { data, error, loading } = useLoad(id, load)

  if (error) return <ErrorText>{error}</ErrorText>
  if (loading) return <p className="text-muted">Loading…</p>
  if (!data) {
    return <EditorNotFound message="This meal was not found. It may have been deleted." tab="meals" backText="Go to your saved meals" />
  }
  return <MealForm savedMeal={data} />
}

function MealForm({ savedMeal }: { savedMeal?: SavedMeal }) {
  const leave = useLeaveEditor('meals')
  const [name, setName] = useState(savedMeal?.name ?? '')
  // An item is only marked as deleted when nothing else explains why it cannot be logged.
  const [drafts, setDrafts] = useState(() =>
    (savedMeal?.items ?? []).map((item) => draftFromItem(item, itemProblem(item) === 'archived')),
  )
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)

  async function save() {
    if (saving) return
    const next: Errors = {}
    if (!name.trim()) next.name = 'Enter a name.'
    if (drafts.length === 0) next.items = 'Add at least one food.'
    else if (drafts.some(blocksSave)) next.items = 'Change or remove the marked items before saving.'
    setErrors(next)
    if (Object.keys(next).length) return

    // PUT replaces the name and the whole list, so the full list goes along every time.
    const body = { name: name.trim(), items: toPortionsIn(drafts) }
    setSaving(true)
    setError('')
    try {
      await (savedMeal ? nutritionApi.updateSavedMeal(savedMeal.id, body) : nutritionApi.createSavedMeal(body))
      leave()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the meal')
      setSaving(false)
    }
  }

  return (
    <>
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
          message={`Delete ${savedMeal.name}? Diary entries you already logged from it are kept.`}
          confirmLabel="Delete"
          onConfirm={async () => {
            // A meal that is already gone (deleted on another device) counts as deleted.
            await nutritionApi.deleteSavedMeal(savedMeal.id).catch(nullWhenMissing)
            leave()
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  )
}
