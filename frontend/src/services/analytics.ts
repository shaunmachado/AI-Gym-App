import type { Page } from '../types/exercise'
import type {
  BodyMeasurement,
  BodyMeasurementInput,
  BodyWeightSeries,
  Dashboard,
  ExerciseAnalytics,
  MuscleGroups,
  PersonalRecord,
  RecordType,
  Strength,
  TimeRange,
  VolumeSeries,
} from '../types/analytics'
import { request } from './api'
import { toQuery } from './query'

export const analyticsApi = {
  dashboard: (range: TimeRange) => request<Dashboard>(`/analytics/dashboard${toQuery({ range })}`),
  strength: (exerciseId: number, range: TimeRange) =>
    request<Strength>(`/analytics/strength${toQuery({ exercise_id: exerciseId, range })}`),
  exercise: (exerciseId: number, range: TimeRange) =>
    request<ExerciseAnalytics>(`/exercises/${exerciseId}/analytics${toQuery({ range })}`),
  volume: (range: TimeRange) => request<VolumeSeries>(`/analytics/volume${toQuery({ range, group_by: 'week' })}`),
  muscleGroups: (range: TimeRange) => request<MuscleGroups>(`/analytics/muscle-groups${toQuery({ range })}`),
  personalRecords: (params: { exercise_id?: number; limit?: number } = {}) =>
    request<PersonalRecord[]>(`/analytics/personal-records${toQuery(params)}`),
  bodyWeight: (range: TimeRange) => request<BodyWeightSeries>(`/analytics/body-weight${toQuery({ range })}`),
}

export const bodyApi = {
  list: (limit = 100, offset = 0) =>
    request<Page<BodyMeasurement>>(`/body-measurements${toQuery({ limit, offset })}`),
  create: (data: BodyMeasurementInput) =>
    request<BodyMeasurement>('/body-measurements', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: number, data: BodyMeasurementInput) =>
    request<BodyMeasurement>(`/body-measurements/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  remove: (id: number) => request<void>(`/body-measurements/${id}`, { method: 'DELETE' }),
}

export const TIME_RANGES: { value: TimeRange; label: string }[] = [
  { value: '7d', label: '7D' },
  { value: '30d', label: '30D' },
  { value: '90d', label: '90D' },
  { value: '6m', label: '6M' },
  { value: '1y', label: '1Y' },
  { value: 'all', label: 'All' },
]

export const RECORD_LABELS: Record<RecordType, string> = {
  max_weight: 'Heaviest weight',
  max_reps_at_weight: 'Most reps at weight',
  estimated_1rm: 'Estimated 1RM',
  max_set_volume: 'Best set volume',
}

/** Compact number: 1234.5 -> "1,234.5"; 12345 -> "12.3k"; null -> "—". */
export function formatNumber(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—'
  if (Math.abs(value) >= 10000) return `${(value / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return value.toLocaleString('en-US', { maximumFractionDigits: digits })
}

/** Signed percentage: 16 -> "+16%", -2.5 -> "−2.5%". */
export function formatPct(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  const text = `${Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`
  if (value > 0) return `+${text}`
  if (value < 0) return `\u2212${text}`
  return text
}

/** "2026-12-08" or an ISO timestamp -> "Dec 8". Plain dates are not shifted by the time zone. */
export function formatShortDate(value: string): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value)
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

export function formatLongDate(value: string): string {
  return new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** One line describing a personal record, e.g. "180 lb × 8" or "Est. 228 lb". */
export function describeRecord(record: PersonalRecord): string {
  const { unit } = record
  switch (record.record_type) {
    case 'max_reps_at_weight':
      return record.weight === null
        ? `${record.value} reps`
        : `${record.value} reps at ${formatNumber(record.weight, 2)} ${unit}`
    case 'estimated_1rm':
      return `Est. ${formatNumber(record.value, 1)} ${unit}`
    case 'max_set_volume':
      return `${formatNumber(record.value, 0)} ${unit} in one set`
    default:
      return `${formatNumber(record.value, 2)} ${unit}${record.reps ? ` × ${record.reps}` : ''}`
  }
}
