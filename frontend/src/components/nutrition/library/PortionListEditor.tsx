import { Pencil, Plus, Trash2, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import type { Food } from '../../../types/nutrition'
import { Button, SecondaryButton, Sheet } from '../../ui'
import { FoodSearch } from '../FoodSearch'
import { defaultPortion, fmt1, fmtKcal, parseQuantity, portionAmount, scaleNutrients } from '../portion'
import { PortionPicker, type PortionValue } from '../PortionPicker'
import {
  MAX_PORTIONS,
  type PortionDraft,
  type PortionListKind,
  type PortionProblem,
  draftAmount,
  draftCounts,
  draftFromFood,
  draftNutrients,
  draftProblem,
  portionListId,
  portionText,
  problemText,
} from './portions'

const WORDS = {
  recipe: {
    title: 'Ingredients',
    add: 'Add ingredient',
    confirm: 'Add to recipe',
    empty: 'No ingredients yet. Add the foods that go into the dish.',
    full: `A recipe can have up to ${MAX_PORTIONS} ingredients.`,
    archived: 'It stays in the recipe until you remove it.',
  },
  meal: {
    title: 'Items',
    add: 'Add food',
    confirm: 'Add to meal',
    empty: 'No items yet. Add the foods you eat together.',
    full: `A meal can have up to ${MAX_PORTIONS} items.`,
    archived: 'It is skipped when the meal is logged.',
  },
} as const

type Step =
  | { kind: 'pick' }
  | { kind: 'add'; food: Food; portion: PortionValue }
  | { kind: 'change'; key: number; food: Food; portion: PortionValue }

const startPortion = (food: Food): PortionValue => {
  const start = defaultPortion(food)
  return { quantity: String(start.quantity), unit: start.unit }
}

/** The foods and portions of a recipe or a saved meal: add one (pick a food, then its portion),
 * change a portion, remove one. Rows whose food can no longer be used say what is wrong. */
export function PortionListEditor({
  kind,
  drafts,
  onChange,
  excludeFoodId,
  error,
}: {
  kind: PortionListKind
  drafts: PortionDraft[]
  onChange: (drafts: PortionDraft[]) => void
  /** A food that cannot be picked: the recipe being edited, which cannot contain itself. */
  excludeFoodId?: number
  error?: string
}) {
  const [step, setStep] = useState<Step | null>(null)
  const words = WORDS[kind]
  const listId = portionListId(kind)
  const close = () => setStep(null)

  // Two rows can have the same food: their buttons then say which row they are.
  const rowName = (draft: PortionDraft, index: number) =>
    drafts.some((other) => other !== draft && other.name === draft.name) ? `${draft.name}, row ${index + 1}` : draft.name

  const whatToDo = (problem: PortionProblem) =>
    problem === 'archived' ? words.archived : problem === 'unit' ? 'Change the portion.' : 'Remove it to save.'

  function change(draft: PortionDraft, food: Food) {
    // A portion that no longer fits the food (its serving size is gone) starts over from the food's default.
    const fits = portionAmount(food, draft.quantity, draft.unit) != null
    setStep({
      kind: 'change',
      key: draft.key,
      food,
      portion: fits ? { quantity: String(draft.quantity), unit: draft.unit } : startPortion(food),
    })
  }

  function confirm(current: Exclude<Step, { kind: 'pick' }>) {
    const quantity = parseQuantity(current.portion.quantity)
    if (quantity == null || portionAmount(current.food, quantity, current.portion.unit) == null) return
    const { unit } = current.portion
    if (current.kind === 'add') onChange([...drafts, draftFromFood(current.food, quantity, unit)])
    else onChange(drafts.map((draft) => (draft.key === current.key ? { ...draft, quantity, unit } : draft)))
    close()
  }

  return (
    // It can take the focus, though not by Tab: a save that the list stops moves the focus here.
    <section
      id={listId}
      tabIndex={-1}
      aria-label={words.title}
      aria-describedby={error ? `${listId}-error` : undefined}
      className="space-y-3 focus:outline-none"
    >
      <h2 className="font-semibold">{words.title}</h2>
      {drafts.length === 0 ? (
        <p className="text-sm text-muted">{words.empty}</p>
      ) : (
        <ul className="divide-y divide-line">
          {drafts.map((draft, index) => {
            const problem = draftProblem(draft, kind)
            const nutrients = draftCounts(draft, kind) ? draftNutrients(draft) : null
            // The portion can be changed while the food still has values to work it out from.
            const food = draft.food && draft.food.per_100.energy_kcal != null ? draft.food : null
            const details = (
              <>
                <p className="truncate font-medium">{draft.name}</p>
                <p className="truncate text-sm text-muted">
                  {[
                    portionText({ ...draft, amount: draftAmount(draft), basis: draft.food?.basis ?? 'g' }),
                    nutrients && `${fmtKcal(nutrients.energy_kcal)} kcal`,
                    draft.brand,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {problem && (
                  <p className="mt-1 flex gap-1.5 text-xs text-amber-200">
                    <TriangleAlert size={14} className="mt-px shrink-0" aria-hidden />
                    <span>
                      {problemText(problem, draft)} {whatToDo(problem)}
                    </span>
                  </p>
                )}
              </>
            )
            return (
              <li key={draft.key} className="flex items-center gap-1 py-2.5">
                {food ? (
                  <button type="button" onClick={() => change(draft, food)} className="min-w-0 flex-1 text-left">
                    {details}
                  </button>
                ) : (
                  <div className="min-w-0 flex-1">{details}</div>
                )}
                {food && (
                  <button
                    type="button"
                    onClick={() => change(draft, food)}
                    aria-label={`Change the portion of ${rowName(draft, index)}`}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2"
                  >
                    <Pencil size={18} aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onChange(drafts.filter((other) => other.key !== draft.key))}
                  aria-label={`Remove ${rowName(draft, index)}`}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-red-300"
                >
                  <Trash2 size={18} aria-hidden />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {error && (
        <p id={`${listId}-error`} role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      {drafts.length < MAX_PORTIONS ? (
        <button
          type="button"
          onClick={() => setStep({ kind: 'pick' })}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm font-medium
            text-accent hover:border-accent"
        >
          <Plus size={18} aria-hidden /> {words.add}
        </button>
      ) : (
        <p className="text-sm text-muted">{words.full}</p>
      )}

      {step && (
        <Sheet title={step.kind === 'change' ? `Portion of ${step.food.name}` : words.add} onClose={close}>
          {step.kind === 'pick' ? (
            <FoodSearch onPick={(food) => setStep({ kind: 'add', food, portion: startPortion(food) })} excludeFoodId={excludeFoodId} />
          ) : (
            <div className="space-y-5">
              <div className="min-w-0">
                <h3 className="truncate text-lg font-bold">{step.food.name}</h3>
                {step.food.brand && <p className="truncate text-muted">{step.food.brand}</p>}
                {step.food.serving_size != null && (
                  <p className="text-sm text-muted">
                    Serving: {step.food.serving_label ? `${step.food.serving_label}, ` : ''}
                    {fmt1(step.food.serving_size)} {step.food.basis}
                  </p>
                )}
              </div>
              {step.food.per_100.energy_kcal == null ? (
                <p role="status" className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm text-amber-200">
                  This food has no calories, so it cannot be used here. Choose a different food.
                </p>
              ) : (
                <>
                  <PortionPicker
                    food={step.food}
                    servingLabel={step.food.serving_label}
                    value={step.portion}
                    onChange={(portion) => setStep({ ...step, portion })}
                    preview={(amount) => scaleNutrients(step.food.per_100, amount)}
                  />
                  <Button
                    onClick={() => confirm(step)}
                    disabled={portionAmount(step.food, parseQuantity(step.portion.quantity) ?? 0, step.portion.unit) == null}
                  >
                    {step.kind === 'add' ? words.confirm : 'Update portion'}
                  </Button>
                </>
              )}
              {step.kind === 'add' && (
                <SecondaryButton onClick={() => setStep({ kind: 'pick' })} className="h-12 w-full">
                  Choose a different food
                </SecondaryButton>
              )}
            </div>
          )}
        </Sheet>
      )}
    </section>
  )
}
