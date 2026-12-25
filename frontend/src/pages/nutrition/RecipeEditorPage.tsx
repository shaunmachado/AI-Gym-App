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
  parsePositive,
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

function RecipeForm({ recipe }: { recipe?: Recipe }) {
  const leave = useLeaveEditor('recipes')
  const [name, setName] = useState(recipe?.name ?? '')
  const [servings, setServings] = useState(recipe ? String(recipe.servings) : '1')
  const [cookedWeight, setCookedWeight] = useState(recipe?.cooked_weight == null ? '' : String(recipe.cooked_weight))
  const [notes, setNotes] = useState(recipe?.notes ?? '')
  // An ingredient the API reports as not available has a food that was deleted (or is gone altogether).
  const [drafts, setDrafts] = useState(() => (recipe?.ingredients ?? []).map((item) => draftFromItem(item, !item.available)))
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)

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
    else if (drafts.some(blocksSave)) next.ingredients = 'Change or remove the marked ingredients before saving.'
    setErrors(next)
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
      leave()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the recipe')
      setSaving(false)
    }
  }

  return (
    <>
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
          message={`Delete ${recipe.name}? Diary entries you already logged from it are kept.`}
          confirmLabel="Delete"
          onConfirm={async () => {
            // A recipe that is already gone (deleted on another device) counts as deleted.
            await nutritionApi.deleteRecipe(recipe.id).catch(nullWhenMissing)
            leave()
          }}
          onClose={() => setDeleting(false)}
        />
      )}
    </>
  )
}
