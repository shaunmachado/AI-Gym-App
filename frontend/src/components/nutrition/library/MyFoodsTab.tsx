import { Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { ApiError } from '../../../services/api'
import { nutritionApi } from '../../../services/nutrition'
import type { Food } from '../../../types/nutrition'
import { ErrorText, SecondaryButton, Sheet } from '../../ui'
import { ConfirmSheet } from '../ConfirmSheet'
import { FoodForm } from '../FoodForm'
import { initialFoodValues } from '../foodValues'
import { type FoodRow, foodRows, per100Label, shortName } from './foodLabel'
import { LogFoodButton } from './LogFoodButton'
import { useFoodList } from './useFoodList'

const LIMIT = 100
// From this many foods on, the list gets a filter box.
const FILTER_FROM = 8

type Overlay = { kind: 'create' } | { kind: 'edit'; food: Food } | { kind: 'delete'; food: Food } | null

/** What the delete question asks. The brand goes along: two foods can have the same name, and this says
 * which one goes. When the brand is the same too (or neither has one), the food's place and its calories say it. */
function deleteQuestion(food: Food, same: FoodRow['same']) {
  const name = `${shortName(food.name)}${food.brand ? `, ${shortName(food.brand)}` : ''}`
  const which = same
    ? ` ${same.count} foods in the list go by this name. This is number ${same.place} of them: row ${same.row}, ${per100Label(food)}.`
    : ''
  return `Delete ${name}?${which} It leaves your foods and the search. Diary entries you already logged with it are kept.`
}

/** Library tab: the user's hand-entered foods, with create, edit and delete. */
export function MyFoodsTab() {
  const [filter, setFilter] = useState('')
  const { foods, error, loading, reload, patch, remove } = useFoodList('custom', filter, LIMIT)
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [filterShown, setFilterShown] = useState(false)
  const filtering = filter.trim() !== ''
  // The filter asks the API, so a short filtered list says nothing about how many foods there are:
  // once the whole list was long enough for the box, the box stays.
  if (!filterShown && !filtering && foods && foods.length >= FILTER_FROM) setFilterShown(true)

  const rows = foodRows(foods ?? [])
  const close = () => setOverlay(null)
  // The list is asked for again after every change (its order and the filter are the API's). Until it
  // is back the old one stays on screen, so a changed or deleted row is put right in it at once: a row
  // that still showed the old food could be edited again from the old values, or deleted twice.
  const changed = () => {
    close()
    reload()
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-muted">My foods</h2>
        <button
          type="button"
          onClick={() => setOverlay({ kind: 'create' })}
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-sm font-semibold text-black hover:bg-accent-strong"
        >
          <Plus size={16} aria-hidden /> New food
        </button>
      </div>

      {(filterShown || filtering) && (
        <label className="relative block">
          <span className="sr-only">Filter my foods</span>
          <Search size={18} className="absolute top-1/2 left-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            placeholder="Filter by name or brand"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            className="h-12 w-full rounded-xl border border-line bg-surface-2 pr-4 pl-11 text-base text-neutral-100
              placeholder:text-neutral-500 focus:border-accent focus:outline-none"
          />
        </label>
      )}

      {loading && !foods && <p className="text-sm text-muted">Loading…</p>}
      {error && (
        <>
          <ErrorText>{error}</ErrorText>
          <SecondaryButton onClick={reload} className="w-full">
            Try again
          </SecondaryButton>
        </>
      )}

      {foods?.length === 0 &&
        (filtering ? (
          <p className="rounded-xl border border-line p-4 text-sm text-muted">None of your foods match “{filter.trim()}”.</p>
        ) : (
          <div className="space-y-2 rounded-xl border border-line p-4 text-sm text-muted">
            <p className="font-medium text-neutral-200">No foods of your own yet.</p>
            <p>
              Tap New food to enter one from its label. A food you enter while adding to the diary, for example after a
              barcode that was not found, is kept here too.
            </p>
          </div>
        ))}

      {!!foods?.length && (
        <>
          <ul aria-label="My foods" className="divide-y divide-line rounded-xl border border-line">
            {rows.map(({ food, label }) => (
              <li key={food.id} className="flex items-center py-1.5 pr-1 pl-4">
                <div className="mr-1 min-w-0 flex-1">
                  <p className="truncate font-medium">{food.name}</p>
                  <p className="truncate text-sm text-muted">{[per100Label(food), food.brand].filter(Boolean).join(' · ')}</p>
                </div>
                <LogFoodButton food={food} label={label} />
                <button
                  type="button"
                  onClick={() => setOverlay({ kind: 'edit', food })}
                  aria-label={`Edit ${label}`}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2"
                >
                  <Pencil size={18} aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => setOverlay({ kind: 'delete', food })}
                  aria-label={`Delete ${label}`}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-red-300"
                >
                  <Trash2 size={18} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          {foods.length >= LIMIT && (
            <p className="text-sm text-muted">These are the first {LIMIT}. Type in the filter to find the others.</p>
          )}
        </>
      )}

      {overlay?.kind === 'create' && (
        <Sheet title="New food" onClose={close}>
          <FoodForm
            initial={initialFoodValues()}
            onSaved={() => {
              // A filter that is still on could hide the food that was just made.
              setFilter('')
              changed()
            }}
            onCancel={close}
          />
        </Sheet>
      )}
      {overlay?.kind === 'edit' && (
        <Sheet title="Edit food" onClose={close}>
          <FoodForm
            initial={initialFoodValues(overlay.food)}
            editing={overlay.food}
            onSaved={(food) => {
              patch(food.id, food)
              changed()
            }}
            onCancel={close}
          />
        </Sheet>
      )}
      {overlay?.kind === 'delete' && (
        <ConfirmSheet
          title="Delete food?"
          message={deleteQuestion(overlay.food, rows.find((row) => row.food.id === overlay.food.id)?.same)}
          confirmLabel="Delete"
          onConfirm={async () => {
            // A food that is already gone (deleted on another device) counts as deleted.
            await nutritionApi.deleteFood(overlay.food.id).catch((err: unknown) => {
              if (!(err instanceof ApiError && err.status === 404)) throw err
            })
            remove(overlay.food.id)
            changed()
          }}
          onClose={close}
        />
      )}
    </div>
  )
}
