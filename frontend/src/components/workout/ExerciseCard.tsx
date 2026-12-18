import { ArrowDown, ArrowUp, Check, History, MoreHorizontal, Plus, Repeat2, StickyNote, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import type { WorkoutSync } from '../../pages/workout/sync'
import type { WeightUnit } from '../../types/api'
import type { SetType, WorkoutExercise, WorkoutSet } from '../../types/workout'
import { Sheet } from '../ui'
import {
  completionChanges,
  formatClock,
  formatDate,
  formatSet,
  parseNumber,
  previousFor,
  SET_TYPES,
  setLabel,
  suggestionFor,
} from './format'

const plain = (value: string | number | null) => (value === null ? '' : String(Number(value)))

/** A numeric input that edits a draft and saves on blur or Enter (numeric keypad on phones). */
function NumberCell({
  value,
  placeholder,
  label,
  decimal = false,
  disabled = false,
  onCommit,
}: {
  value: string
  placeholder?: string
  label: string
  decimal?: boolean
  disabled?: boolean
  onCommit: (value: number | null) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      aria-label={label}
      inputMode={decimal ? 'decimal' : 'numeric'}
      enterKeyHint="done"
      autoComplete="off"
      disabled={disabled}
      value={draft ?? value}
      placeholder={placeholder}
      onFocus={(e) => {
        setDraft(value)
        e.currentTarget.select()
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== value) {
          const parsed = parseNumber(draft)
          if (parsed !== undefined) onCommit(parsed)
        }
        setDraft(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
      className="h-11 w-full min-w-0 rounded-lg bg-surface-2 text-center text-base font-medium tabular-nums
        placeholder:text-neutral-600 focus:outline-2 focus:outline-accent disabled:opacity-60"
    />
  )
}

function SetOptionsSheet({
  set,
  label,
  sync,
  onClose,
}: {
  set: WorkoutSet
  label: string
  sync: WorkoutSync
  onClose: () => void
}) {
  const [notes, setNotes] = useState(set.notes ?? '')
  const choose = (setType: SetType) => sync.updateSet(set.id, { set_type: setType })
  return (
    <Sheet title={`Set ${label}`} onClose={onClose}>
      <div className="space-y-5">
        <div>
          <p className="mb-2 text-sm text-muted">Set type</p>
          <div className="grid grid-cols-3 gap-2">
            {SET_TYPES.map((type) => (
              <button
                key={type.value}
                aria-pressed={set.set_type === type.value}
                onClick={() => choose(type.value)}
                className={`h-11 rounded-xl border text-sm ${
                  set.set_type === type.value ? 'border-accent bg-accent/15 text-accent' : 'border-line text-neutral-200'
                }`}
              >
                {type.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm text-muted">
            RIR (reps in reserve)
            <NumberCell
              label="RIR"
              decimal
              value={plain(set.rir)}
              placeholder="optional"
              onCommit={(rir) => sync.updateSet(set.id, { rir: rir === null ? null : Math.min(10, rir) })}
            />
          </label>
          <label className="block text-sm text-muted">
            RPE (1-10)
            <NumberCell
              label="RPE"
              decimal
              value={plain(set.rpe)}
              placeholder="optional"
              onCommit={(rpe) =>
                sync.updateSet(set.id, { rpe: rpe === null ? null : Math.min(10, Math.max(1, rpe)) })
              }
            />
          </label>
        </div>
        <label className="block text-sm text-muted">
          Set notes
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => notes !== (set.notes ?? '') && sync.updateSet(set.id, { notes: notes || null })}
            rows={2}
            className="mt-1 w-full rounded-xl border border-line bg-surface-2 p-3 text-base text-neutral-100"
          />
        </label>
        <button
          onClick={() => {
            sync.removeSet(set.id)
            onClose()
          }}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-red-500/40 text-red-300"
        >
          <Trash2 size={16} aria-hidden /> Delete set
        </button>
      </div>
    </Sheet>
  )
}

export function ExerciseCard({
  exercise,
  sync,
  unit,
  defaultRest,
  isFirst,
  isLast,
  onSetCompleted,
  onReplace,
}: {
  exercise: WorkoutExercise
  sync: WorkoutSync
  unit: WeightUnit
  defaultRest: number
  isFirst: boolean
  isLast: boolean
  /** Called with the rest length when a set is ticked off. */
  onSetCompleted?: (restSeconds: number) => void
  onReplace: (exercise: WorkoutExercise) => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(Boolean(exercise.notes))
  const [notes, setNotes] = useState(exercise.notes ?? '')
  const [optionsFor, setOptionsFor] = useState<number | null>(null)
  const timed = exercise.tracking_method === 'duration' || exercise.tracking_method === 'distance_duration'
  const rest = exercise.rest_seconds ?? defaultRest
  const hasCompleted = exercise.sets.some((s) => s.is_completed)
  const optionsSet = exercise.sets.find((s) => s.id === optionsFor)

  function toggle(index: number) {
    // Read the latest state: an input may have just saved on blur.
    const latest = sync.workout?.exercises.find((e) => e.id === exercise.id) ?? exercise
    const set = latest.sets[index]
    if (!set) return
    if (set.is_completed) {
      sync.updateSet(set.id, { is_completed: false })
      return
    }
    sync.updateSet(set.id, completionChanges(latest, index))
    onSetCompleted?.(rest)
  }

  const target = [
    exercise.target_sets ? `${exercise.target_sets} sets` : null,
    exercise.rep_min !== null || exercise.rep_max !== null
      ? `${exercise.rep_min ?? ''}${exercise.rep_min !== null && exercise.rep_max !== null ? '–' : ''}${exercise.rep_max ?? ''} reps`
      : null,
    `rest ${formatClock(rest)}`,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <section aria-label={exercise.exercise_name} className="rounded-2xl border border-line bg-surface-1 p-3">
      <header className="mb-3 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-lg font-semibold">
            <Link to={`/workout/exercise/${exercise.exercise_id}`} className="hover:text-accent">
              {exercise.exercise_name}
            </Link>
          </h3>
          <p className="text-xs text-muted">{target}</p>
          {exercise.previous && (
            <p className="text-xs text-muted">Previous workout · {formatDate(exercise.previous.date)}</p>
          )}
        </div>
        <button
          aria-label={`More options for ${exercise.exercise_name}`}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
          className="grid size-11 place-items-center rounded-xl text-muted hover:bg-surface-2"
        >
          <MoreHorizontal size={20} aria-hidden />
        </button>
      </header>

      {menuOpen && (
        <div className="mb-3 grid grid-cols-5 gap-1 text-[11px]">
          {[
            { label: 'Notes', icon: StickyNote, action: () => setNotesOpen(true) },
            { label: 'Up', icon: ArrowUp, action: () => sync.moveExercise(exercise.id, -1), disabled: isFirst },
            { label: 'Down', icon: ArrowDown, action: () => sync.moveExercise(exercise.id, 1), disabled: isLast },
            { label: 'Replace', icon: Repeat2, action: () => onReplace(exercise), disabled: hasCompleted },
            { label: 'Remove', icon: Trash2, action: () => sync.removeExercise(exercise.id) },
          ].map(({ label, icon: Icon, action, disabled }) => (
            <button
              key={label}
              disabled={disabled}
              onClick={() => {
                action()
                setMenuOpen(false)
              }}
              className="flex h-14 flex-col items-center justify-center gap-1 rounded-xl bg-surface-2 text-neutral-200 disabled:opacity-40"
            >
              <Icon size={18} aria-hidden />
              {label}
            </button>
          ))}
          <Link
            to={`/workout/exercise/${exercise.exercise_id}`}
            className="col-span-5 mt-1 flex items-center justify-center gap-1 text-xs text-muted hover:text-accent"
          >
            <History size={14} aria-hidden /> Exercise history
          </Link>
        </div>
      )}

      {notesOpen && (
        <textarea
          aria-label={`Notes for ${exercise.exercise_name}`}
          placeholder="Exercise notes (seat height, grip, cues…)"
          value={notes}
          rows={2}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => notes !== (exercise.notes ?? '') && sync.updateExercise(exercise.id, { notes: notes || null })}
          className="mb-3 w-full rounded-xl border border-line bg-surface-2 p-3 text-sm text-neutral-100"
        />
      )}

      <div className="grid grid-cols-[2rem_minmax(0,1fr)_4rem_3rem_2.5rem_2.75rem] items-center gap-1 text-center">
        <span className="text-[11px] text-muted uppercase">Set</span>
        <span className="text-[11px] text-muted uppercase">Previous</span>
        <span className="text-[11px] text-muted uppercase">{timed ? 'Sec' : unit}</span>
        <span className="text-[11px] text-muted uppercase">{timed ? 'm' : 'Reps'}</span>
        <span className="text-[11px] text-muted uppercase">RIR</span>
        <span className="text-[11px] text-muted uppercase">
          <Check size={14} className="mx-auto" aria-label="Done" />
        </span>

        {exercise.sets.length === 0 && exercise.id < 0 && (
          <p className="col-span-6 py-2 text-sm text-muted">Loading sets…</p>
        )}

        {exercise.sets.map((set, index) => {
          const label = setLabel(exercise.sets, index)
          const previous = previousFor(exercise, index)
          const suggestion = suggestionFor(exercise, index)
          const rowTone = set.is_completed ? 'bg-accent/10' : ''
          return (
            <div key={set.id} className={`col-span-6 grid grid-cols-subgrid items-center rounded-xl py-1 ${rowTone}`}>
              <button
                aria-label={`Set ${label} options`}
                onClick={() => setOptionsFor(set.id)}
                className={`h-11 rounded-lg text-sm font-semibold ${
                  set.set_type === 'working' ? 'text-neutral-200' : 'text-amber-300'
                } hover:bg-surface-2`}
              >
                {label}
              </button>
              <span className="truncate text-xs text-muted tabular-nums" data-testid="previous">
                {previous ? formatSet(previous, unit) : '—'}
              </span>
              {timed ? (
                <NumberCell
                  label={`Set ${label} seconds`}
                  value={plain(set.duration_seconds)}
                  placeholder={previous?.duration_seconds ? String(previous.duration_seconds) : ''}
                  onCommit={(v) => sync.updateSet(set.id, { duration_seconds: v === null ? null : Math.round(v) })}
                />
              ) : (
                <NumberCell
                  label={`Set ${label} weight`}
                  decimal
                  value={plain(set.weight)}
                  placeholder={suggestion.weight !== null ? plain(suggestion.weight) : ''}
                  onCommit={(weight) =>
                    sync.updateSet(set.id, { weight, weight_unit: set.weight_unit ?? unit })
                  }
                />
              )}
              {timed ? (
                <NumberCell
                  label={`Set ${label} distance`}
                  decimal
                  value={plain(set.distance_m)}
                  onCommit={(v) => sync.updateSet(set.id, { distance_m: v })}
                />
              ) : (
                <NumberCell
                  label={`Set ${label} reps`}
                  value={plain(set.reps)}
                  placeholder={suggestion.reps !== null ? String(suggestion.reps) : ''}
                  onCommit={(reps) => sync.updateSet(set.id, { reps: reps === null ? null : Math.round(reps) })}
                />
              )}
              <NumberCell
                label={`Set ${label} RIR`}
                decimal
                value={plain(set.rir)}
                onCommit={(rir) => sync.updateSet(set.id, { rir: rir === null ? null : Math.min(10, rir) })}
              />
              <button
                aria-label={set.is_completed ? `Set ${label} done, tap to undo` : `Complete set ${label}`}
                aria-pressed={set.is_completed}
                onClick={() => toggle(index)}
                className={`grid h-11 place-items-center rounded-lg border-2 transition ${
                  set.is_completed ? 'border-accent bg-accent text-black' : 'border-line text-transparent hover:border-accent'
                }`}
              >
                <Check size={20} strokeWidth={3} aria-hidden />
              </button>
            </div>
          )
        })}
      </div>

      <button
        onClick={() => sync.addSet(exercise.id)}
        className="mt-3 flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-surface-2 text-sm font-medium text-neutral-200 hover:text-accent"
      >
        <Plus size={16} aria-hidden /> Add set
      </button>

      {optionsSet && (
        <SetOptionsSheet
          set={optionsSet}
          label={setLabel(exercise.sets, exercise.sets.indexOf(optionsSet))}
          sync={sync}
          onClose={() => setOptionsFor(null)}
        />
      )}
    </section>
  )
}
