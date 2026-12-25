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
  draftFromIngredient,
  draftRows,
  draftsFromRows,
  isPortionRows,
  parsePositive,
  portionListId,
  recipePreview,
  toPortionsIn,
} from '../../components/nutrition/library/portions'
import { fmt1 } from '../../components/nutrition/portion'
import { useLoad } from '../../components/progress/useLoad'
import { Button, Card, ErrorText, SecondaryButton, TextField } from '../../components/ui'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import type { Recipe } from '../../types/nutrition'

const MAX_SERVINGS = 1000
const MAX_COOKED_WEIGHT = 100000

type Errors = Partial<Record<'name' | 'servings' | 'cooked_weight' | 'ingredients', string>>

// What can stop a save, in the order of the screen: where the focus goes, and what the summary calls it.
const INVALID: Record<keyof Errors, InvalidField> = {
  name: { id: 'recipe-name', label: 'name' },
  servings: { id: 'recipe-servings', label: 'servings' },
  cooked_weight: { id: 'recipe-cooked-weight', label: 'cooked weight' },
  ingredients: { id: portionListId('recipe'), label: 'ingredients' },
}

/** Create a recipe (/nutrition/recipes/new) or edit one (/nutrition/recipes/:recipeId). */
export default function RecipeEditorPage() {
  const { recipeId } = useParams()
  return (
    <div className="space-y-4">
      <EditorHeader title={recipeId === undefined ? 'New recipe' : 'Edit recipe'} tab="recipes" backLabel="Back to recipes" />
      {recipeId === undefined ? <RecipeForm /> : <SavedRecipe key={recipeId} id={recipeId} />}
    </div>
  )
}

function SavedRecipe({ id }: { id: string }) {
  const recipeId = /^\d+$/.test(id) ? Number(id) : null
  const load = useCallback(
    () => (recipeId == null ? Promise.resolve(null) : nutritionApi.recipe(recipeId).catch(nullWhenMissing)),
    [recipeId],
  )
  const { data, error, loading } = useLoad(id, load)

  if (error) return <ErrorText>{error}</ErrorText>
  if (loading) return <p className="text-muted">Loading…</p>
  if (!data) {
    return <EditorNotFound message="This recipe was not found. It may have been deleted." tab="recipes" backText="Go to your recipes" />
  }
  return <RecipeForm recipe={data} />
}

/** The form as text fields and rows: what is kept while it is not saved (editorDraft.ts). */
interface RecipeFormValues {
  name: string
  servings: string
  cookedWeight: string
  notes: string
  rows: PortionRow[]
}

const isFormValues = (value: unknown): value is RecipeFormValues => {
  const form = value as Partial<RecipeFormValues> | null
  return (
    typeof form?.name === 'string' &&
    typeof form.servings === 'string' &&
    typeof form.cookedWeight === 'string' &&
    typeof form.notes === 'string' &&
    isPortionRows(form.rows)
  )
}

/** The form as the editor shows it when nothing was kept: the recipe, or an empty form. */
const startValues = (recipe?: Recipe): RecipeFormValues => ({
  name: recipe?.name ?? '',
  servings: recipe ? String(recipe.servings) : '1',
  cookedWeight: recipe?.cooked_weight == null ? '' : String(recipe.cooked_weight),
  notes: recipe?.notes ?? '',
  // Each row has its food as it is now, which says itself whether it was deleted: such an ingredient stays
  // in the recipe and still counts, with the values the food was deleted with. When it lost its serving size
  // before that, its row is the amount the recipe has stored. These rows are what the editor starts from,
  // so that is not a change of the user's.
  rows: draftRows((recipe?.ingredients ?? []).map((item) => draftFromIngredient(item))),
})

function RecipeForm({ recipe }: { recipe?: Recipe }) {
  // "Start over" and "Discard changes" give a new copy of the form, which finds nothing kept.
  const [copy, setCopy] = useState(0)
  return <RecipeFields key={copy} recipe={recipe} onDiscard={() => setCopy((current) => current + 1)} />
}

function RecipeFields({ recipe, onDiscard }: { recipe?: Recipe; onDiscard: () => void }) {
  const leave = useLeaveEditor('recipes')
  const draft = useEditorDraft(`recipe:${recipe?.id ?? 'new'}`, recipe?.updated_at ?? null, isFormValues)
  const [start] = useState(() => startValues(recipe))
  const [startJson] = useState(() => JSON.stringify(start))
  const opened = draft.kept ?? start
  const [name, setName] = useState(opened.name)
  const [servings, setServings] = useState(opened.servings)
  const [cookedWeight, setCookedWeight] = useState(opened.cookedWeight)
  const [notes, setNotes] = useState(opened.notes)
  const [drafts, setDrafts] = useState(() => draftsFromRows(opened.rows))
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const focusFirstInvalid = useFocusFirstInvalid()
  const summary = invalidSummary(invalidAmong(INVALID, errors))

  // Whatever differs from what the editor started with is kept until it is saved, deleted or given up.
  const formJson = JSON.stringify({ name, servings, cookedWeight, notes, rows: draftRows(drafts) } satisfies RecipeFormValues)
  useEffect(() => {
    draft.keep(formJson === startJson ? null : formJson)
  }, [draft, formJson, startJson])

  const servingsValue = parsePositive(servings, MAX_SERVINGS)
  const cookedValue = parsePositive(cookedWeight, MAX_COOKED_WEIGHT)
  const preview = recipePreview(drafts, servingsValue, cookedValue)

  async function save() {
    if (saving) return
    const next: Errors = {}
    if (!name.trim()) next.name = 'Enter a name.'
    if (servingsValue == null) next.servings = `Enter how many servings the recipe makes, above 0 and up to ${MAX_SERVINGS}.`
    if (cookedWeight.trim() && cookedValue == null)
      next.cooked_weight = `Enter a weight above 0 g and up to ${MAX_COOKED_WEIGHT} g, or leave it empty.`
    if (drafts.length === 0) next.ingredients = 'Add at least one ingredient.'
    else if (drafts.some((draft) => blocksSave(draft, 'recipe'))) next.ingredients = 'Change or remove the marked ingredients before saving.'
    setErrors(next)
    // What is wrong is above the Save button, off the screen on a phone: go to it, and say so next to the button.
    focusFirstInvalid(invalidAmong(INVALID, next))
    if (Object.keys(next).length || servingsValue == null) return

    const body = {
      name: name.trim(),
      servings: servingsValue,
      cooked_weight: cookedValue,
      notes: notes.trim() || null,
      // PUT replaces the whole recipe, so the full list goes along every time.
      ingredients: toPortionsIn(drafts),
    }
    setSaving(true)
    setError('')
    try {
      await (recipe ? nutritionApi.updateRecipe(recipe.id, body) : nutritionApi.createRecipe(body))
      draft.forget()
      leave()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the recipe')
      setSaving(false)
    }
  }

  return (
    <>
      {draft.kept && (
        <DraftNotice
          text={recipe ? 'Your changes to this recipe were not saved yet. They are back.' : 'This is the recipe you had not saved yet.'}
          discardLabel={recipe ? 'Discard changes' : 'Start over'}
          onDiscard={() => {
            draft.forget()
            onDiscard()
          }}
        />
      )}
      <Card className="space-y-4">
        <div>
          <TextField
            id="recipe-name"
            label="Name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            autoComplete="off"
            maxLength={300}
            aria-invalid={!!errors.name}
            aria-describedby={errors.name ? 'recipe-name-error' : undefined}
          />
          <FieldError id="recipe-name-error" message={errors.name} />
        </div>
        <div>
          <TextField
            id="recipe-servings"
            label="Servings"
            inputMode="decimal"
            value={servings}
            onChange={(event) => setServings(event.target.value)}
            aria-invalid={!!errors.servings}
            aria-describedby={errors.servings ? 'recipe-servings-error' : undefined}
          />
          <FieldError id="recipe-servings-error" message={errors.servings} />
        </div>
        <div>
          <TextField
            id="recipe-cooked-weight"
            label="Cooked weight (g, optional)"
            inputMode="decimal"
            value={cookedWeight}
            onChange={(event) => setCookedWeight(event.target.value)}
            aria-invalid={!!errors.cooked_weight}
            aria-describedby={errors.cooked_weight ? 'recipe-cooked-weight-hint recipe-cooked-weight-error' : 'recipe-cooked-weight-hint'}
          />
          <p id="recipe-cooked-weight-hint" className="mt-1 text-sm text-muted">
            Weigh the finished dish for exact values. Left empty, the ingredient weights are added up.
          </p>
          <FieldError id="recipe-cooked-weight-error" message={errors.cooked_weight} />
        </div>
        <label htmlFor="recipe-notes" className="block">
          <span className="mb-1.5 block text-sm text-muted">Notes (optional)</span>
          <textarea
            id="recipe-notes"
            rows={3}
            maxLength={5000}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="w-full rounded-xl border border-line bg-surface-2 px-4 py-3 text-base text-neutral-100
              placeholder:text-neutral-500 focus:border-accent focus:outline-none"
          />
        </label>
      </Card>

      <Card>
        <PortionListEditor
          kind="recipe"
          drafts={drafts}
          onChange={(next) => {
            setDrafts(next)
            setErrors((current) => ({ ...current, ingredients: undefined }))
          }}
          excludeFoodId={recipe?.food.id}
          error={errors.ingredients}
        />
      </Card>

      <Card className="space-y-3">
        <h2 className="font-semibold">Preview</h2>
        <NutrientPreview
          label="Whole recipe"
          nutrients={preview.totals}
          note={preview.totalWeight == null ? undefined : `${fmt1(preview.totalWeight)} g in total`}
        />
        <NutrientPreview
          label="Per serving"
          nutrients={preview.perServing}
          note={preview.servingSize == null ? undefined : `1 serving is ${fmt1(preview.servingSize)} g`}
        />
      </Card>

      {error && <ErrorText>{error}</ErrorText>}
      {summary && <ErrorText>{summary}</ErrorText>}
      <Button onClick={save} disabled={saving}>
        {saving ? 'Saving…' : 'Save recipe'}
      </Button>
      {recipe && (
        <SecondaryButton onClick={() => setDeleting(true)} disabled={saving} className="h-12 w-full text-red-300">
          Delete recipe
        </SecondaryButton>
      )}

      {recipe && deleting && (
        <ConfirmSheet
          title="Delete recipe?"
          message={`Delete ${shortName(recipe.name)}? Diary entries you already logged from it are kept.`}
          confirmLabel="Delete"
          onConfirm={async () => {
            // A recipe that is already gone (deleted on another device) counts as deleted.
            await nutritionApi.deleteRecipe(recipe.id).catch(nullWhenMissing)
            draft.forget()
            leave()
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  )
}
