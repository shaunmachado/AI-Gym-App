import type { ExercisePreference, ExercisePreferenceInput, PreferenceStatus } from '../../types/exercise'

/** Text-field values of the preference form. */
export type Draft = Record<'target_sets' | 'rep_min' | 'rep_max' | 'rest_seconds' | 'weight_increment' | 'notes', string>

const toText = (value: number | string | null) => (value === null ? '' : String(value))

export function draftFrom(pref: ExercisePreference): Draft {
  return {
    target_sets: toText(pref.target_sets),
    rep_min: toText(pref.rep_min),
    rep_max: toText(pref.rep_max),
    rest_seconds: toText(pref.rest_seconds),
    weight_increment: pref.weight_increment === null ? '' : String(Number(pref.weight_increment)),
    notes: pref.notes ?? '',
  }
}

const toInt = (value: string) => (value.trim() === '' ? null : Number(value))

/** Checks the draft and builds the request body, or returns an error message. */
export function buildPreference(
  status: PreferenceStatus,
  draft: Draft,
  unit: 'kg' | 'lb',
): ExercisePreferenceInput | string {
  const body: ExercisePreferenceInput = {
    status,
    target_sets: toInt(draft.target_sets),
    rep_min: toInt(draft.rep_min),
    rep_max: toInt(draft.rep_max),
    rest_seconds: toInt(draft.rest_seconds),
    weight_increment: draft.weight_increment.trim() === '' ? null : draft.weight_increment.trim(),
    weight_unit: null,
    notes: draft.notes.trim() || null,
  }
  for (const field of ['target_sets', 'rep_min', 'rep_max', 'rest_seconds'] as const) {
    const value = body[field]
    if (value !== null && (!Number.isInteger(value) || value < 0)) return 'Sets, reps and rest must be whole numbers'
  }
  if (body.target_sets !== null && (body.target_sets < 1 || body.target_sets > 20)) return 'Sets must be between 1 and 20'
  if ((body.rep_min !== null && body.rep_min < 1) || (body.rep_max !== null && body.rep_max < 1)) {
    return 'Reps must be at least 1'
  }
  if (body.rep_min !== null && body.rep_max !== null && body.rep_min > body.rep_max) {
    return 'Minimum reps must not be more than maximum reps'
  }
  if (body.rest_seconds !== null && body.rest_seconds > 1800) return 'Rest must be 30 minutes or less'
  if (body.weight_increment !== null) {
    const increment = Number(body.weight_increment)
    if (!Number.isFinite(increment) || increment <= 0 || increment > 100) return 'Weight increment must be above 0'
    body.weight_unit = unit
  }
  return body
}
