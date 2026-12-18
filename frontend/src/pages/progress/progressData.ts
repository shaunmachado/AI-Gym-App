import type { MuscleGroups } from '../../types/analytics'

/** Chart rows for weekly muscle volume: direct sets plus the weighted share of indirect sets,
 * so a bar's full length equals the weighted weekly sets. */
export function muscleChartRows(data: MuscleGroups) {
  return data.muscles.map((m) => ({
    name: m.name,
    direct: m.weekly_direct_sets,
    indirect: Math.round(m.weekly_indirect_sets * data.indirect_set_weight * 10) / 10,
  }))
}

/** Read a numeric form field: blank means "not entered". */
export function parseOptionalNumber(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}
