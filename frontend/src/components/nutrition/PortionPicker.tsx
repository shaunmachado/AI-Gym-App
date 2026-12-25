import type { Nutrients, PortionUnit } from '../../types/nutrition'
import { Segmented } from './Segmented'
import { type PortionFood, convertQuantity, fmt1, parseQuantity, portionAmount, quickPicks, unitLabel, unitsFor } from './portion'

export interface PortionValue {
  quantity: string
  unit: PortionUnit
}

/** Unit choice, quantity input with quick picks, and the live nutrient preview for that portion. */
export function PortionPicker({
  food,
  servingLabel,
  value,
  onChange,
  preview,
}: {
  food: PortionFood
  servingLabel?: string | null
  value: PortionValue
  onChange: (value: PortionValue) => void
  preview: (amount: number) => Nutrients
}) {
  const quantity = parseQuantity(value.quantity)
  const amount = quantity == null ? null : portionAmount(food, quantity, value.unit)
  const units = unitsFor(food)

  function changeUnit(unit: PortionUnit) {
    if (unit === value.unit) return
    const next = convertQuantity(food, quantity ?? 0, value.unit, unit)
    onChange({ unit, quantity: String(next) })
  }

  return (
    <div className="space-y-4">
      {units.length > 1 && (
        <Segmented
          label="Unit"
          value={value.unit}
          options={units.map((unit) => ({ value: unit, label: unitLabel(unit, servingLabel) }))}
          onChange={changeUnit}
        />
      )}
      <label htmlFor="portion-quantity" className="block">
        <span className="mb-1.5 block text-sm text-muted">
          Quantity ({value.unit === 'serving' ? 'servings' : value.unit})
        </span>
        <input
          id="portion-quantity"
          inputMode="decimal"
          value={value.quantity}
          onChange={(event) => onChange({ ...value, quantity: event.target.value })}
          aria-invalid={quantity == null}
          className="h-14 w-full rounded-xl border border-line bg-surface-2 px-4 text-xl font-semibold text-neutral-100
            focus:border-accent focus:outline-none"
        />
      </label>
      {quantity == null && <p className="text-sm text-red-300">Enter an amount above 0.</p>}
      <div className="grid grid-cols-4 gap-2">
        {quickPicks(value.unit).map((pick) => (
          <button
            key={pick}
            type="button"
            onClick={() => onChange({ ...value, quantity: String(pick) })}
            aria-pressed={quantity === pick}
            className={`h-11 rounded-xl border text-sm font-medium ${
              quantity === pick ? 'border-accent bg-accent/15 text-accent' : 'border-line text-neutral-200'
            }`}
          >
            {pick}
            {value.unit === 'serving' ? '×' : ` ${value.unit}`}
          </button>
        ))}
      </div>
      {value.unit === 'serving' && amount != null && (
        <p className="text-sm text-muted">
          = {fmt1(amount)} {food.basis}
        </p>
      )}
      <PortionPreview nutrients={amount == null ? null : preview(amount)} />
    </div>
  )
}

const MACROS = [
  { key: 'protein_g', label: 'Protein' },
  { key: 'carbs_g', label: 'Carbs' },
  { key: 'fat_g', label: 'Fat' },
] as const

const EXTRAS = [
  { key: 'fiber_g', label: 'Fiber' },
  { key: 'sugar_g', label: 'Sugar' },
] as const

export function PortionPreview({ nutrients }: { nutrients: Nutrients | null }) {
  return (
    <div aria-live="polite" aria-label="This portion" className="rounded-xl bg-surface-2 p-4">
      <p className="text-3xl font-bold">
        <span data-testid="portion-kcal">{fmt1(nutrients?.energy_kcal)}</span>
        <span className="ml-1 text-base font-normal text-muted">kcal</span>
      </p>
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        {MACROS.map(({ key, label }) => (
          <div key={key} className="rounded-lg bg-surface-1 py-2">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="font-semibold">{fmt1(nutrients?.[key])} g</dd>
          </div>
        ))}
      </dl>
      {EXTRAS.some(({ key }) => nutrients?.[key] != null) && (
        <dl className="mt-2 flex gap-4 text-sm text-muted">
          {EXTRAS.filter(({ key }) => nutrients?.[key] != null).map(({ key, label }) => (
            <div key={key} className="flex gap-1">
              <dt>{label}</dt>
              <dd className="text-neutral-200">{fmt1(nutrients?.[key])} g</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
