import type { Nutrients } from '../../../types/nutrition'
import { fmt1 } from '../portion'

const MACROS = [
  { key: 'protein_g', label: 'Protein' },
  { key: 'carbs_g', label: 'Carbs' },
  { key: 'fat_g', label: 'Fat' },
] as const

const EXTRAS = [
  { key: 'fiber_g', label: 'Fiber', unit: 'g' },
  { key: 'sugar_g', label: 'Sugar', unit: 'g' },
  { key: 'saturated_fat_g', label: 'Saturated fat', unit: 'g' },
  { key: 'sodium_mg', label: 'Sodium', unit: 'mg' },
] as const

/** Calories and macros of a whole recipe, one serving or a saved meal, in the look of the portion preview.
 * A value that is not known shows as a dash. */
export function NutrientPreview({ label, nutrients, note }: { label: string; nutrients: Nutrients | null; note?: string }) {
  const extras = EXTRAS.filter(({ key }) => nutrients?.[key] != null)
  return (
    <div role="group" aria-label={label} aria-live="polite" className="rounded-xl bg-surface-2 p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="text-2xl font-bold">
        <span>{fmt1(nutrients?.energy_kcal)}</span>
        <span className="ml-1 text-base font-normal text-muted">kcal</span>
      </p>
      {note && <p className="text-sm text-muted">{note}</p>}
      <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
        {MACROS.map(({ key, label: name }) => (
          <div key={key} className="rounded-lg bg-surface-1 py-2">
            <dt className="text-xs text-muted">{name}</dt>
            <dd className="font-semibold">{fmt1(nutrients?.[key])} g</dd>
          </div>
        ))}
      </dl>
      {extras.length > 0 && (
        <dl className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
          {extras.map(({ key, label: name, unit }) => (
            <div key={key} className="flex gap-1">
              <dt>{name}</dt>
              <dd className="text-neutral-200">
                {fmt1(nutrients?.[key])} {unit}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  )
}
