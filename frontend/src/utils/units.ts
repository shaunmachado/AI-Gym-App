import type { WeightUnit } from '../types/api'

export const KG_PER_LB = 0.45359237

export function convertWeight(value: number, from: WeightUnit, to: WeightUnit): number {
  if (from === to) return value
  return from === 'lb' ? value * KG_PER_LB : value / KG_PER_LB
}

/** Format a weight for display: at most 2 decimals, trailing zeros removed. */
export function formatWeight(value: number | string | null | undefined, unit?: WeightUnit): string {
  if (value === null || value === undefined || value === '') return '—'
  const text = String(Number(Number(value).toFixed(2)))
  return unit ? `${text} ${unit}` : text
}
