import { ArrowDown, ArrowUp, GripVertical, Trash2 } from 'lucide-react'
import type { DragEvent } from 'react'
import type { TemplateExercise, TemplateExerciseChanges } from '../../types/program'
import { InlineNumber, InlineText } from './InlineFields'

const iconButton =
  'grid size-10 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-neutral-100 ' +
  'disabled:opacity-30 disabled:hover:bg-transparent'

/** One planned exercise with inline-editable targets. Fields save on blur. */
export function ExerciseRow({
  exercise,
  index,
  count,
  disabled,
  dragging,
  dropTarget,
  onChange,
  onRemove,
  onMove,
  onArmDrag,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  exercise: TemplateExercise
  index: number
  count: number
  disabled: boolean
  dragging: boolean
  dropTarget: boolean
  onChange: (changes: TemplateExerciseChanges) => void
  onRemove: () => void
  onMove: (to: number) => void
  onArmDrag: (armed: boolean) => void
  onDragStart: (event: DragEvent<HTMLLIElement>) => void
  onDragOver: (event: DragEvent<HTMLLIElement>) => void
  onDrop: (event: DragEvent<HTMLLIElement>) => void
  onDragEnd: () => void
}) {
  const e = exercise
  // Remount inputs whenever the saved values (or the row id, after a new version) change.
  const k = (field: keyof TemplateExercise) => `${e.id}-${field}-${String(e[field])}`

  return (
    <li
      data-testid={`exercise-row-${e.id}`}
      draggable={dragging}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      className={`rounded-xl border bg-surface-2/40 p-3 transition ${
        dropTarget ? 'border-accent' : 'border-line'
      } ${e.superset_group ? 'border-l-4 border-l-accent' : ''}`}
    >
      <div className="mb-2 flex items-center gap-1">
        <button
          type="button"
          aria-label={`Drag ${e.exercise_name}`}
          title="Drag to reorder"
          className={`${iconButton} cursor-grab touch-none`}
          disabled={disabled}
          onPointerDown={() => onArmDrag(true)}
          onPointerUp={() => onArmDrag(false)}
        >
          <GripVertical size={18} aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{e.exercise_name}</p>
          {e.superset_group !== null && <p className="text-xs text-accent">Superset {e.superset_group}</p>}
        </div>
        <button
          type="button"
          aria-label={`Move ${e.exercise_name} up`}
          className={iconButton}
          disabled={disabled || index === 0}
          onClick={() => onMove(index - 1)}
        >
          <ArrowUp size={18} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={`Move ${e.exercise_name} down`}
          className={iconButton}
          disabled={disabled || index === count - 1}
          onClick={() => onMove(index + 1)}
        >
          <ArrowDown size={18} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={`Remove ${e.exercise_name}`}
          className={`${iconButton} hover:text-red-300`}
          disabled={disabled}
          onClick={onRemove}
        >
          <Trash2 size={18} aria-hidden />
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        <InlineNumber
          key={k('target_sets')}
          label="Sets"
          value={e.target_sets}
          min={1}
          max={20}
          disabled={disabled}
          onCommit={(v) => onChange({ target_sets: v })}
        />
        <InlineNumber
          key={k('rep_min')}
          label="Min reps"
          value={e.rep_min}
          min={1}
          max={100}
          allowEmpty
          disabled={disabled}
          onCommit={(v) => onChange({ rep_min: v })}
        />
        <InlineNumber
          key={k('rep_max')}
          label="Max reps"
          value={e.rep_max}
          min={1}
          max={100}
          allowEmpty
          disabled={disabled}
          onCommit={(v) => onChange({ rep_max: v })}
        />
        <InlineNumber
          key={k('rest_seconds')}
          label="Rest"
          suffix="s"
          value={e.rest_seconds}
          max={1800}
          allowEmpty
          disabled={disabled}
          onCommit={(v) => onChange({ rest_seconds: v })}
        />
        <InlineNumber
          key={k('superset_group')}
          label="Superset"
          value={e.superset_group}
          min={1}
          max={50}
          allowEmpty
          disabled={disabled}
          onCommit={(v) => onChange({ superset_group: v })}
        />
      </div>
      <InlineText
        key={k('notes')}
        label={`Notes for ${e.exercise_name}`}
        placeholder="Add a note"
        value={e.notes}
        disabled={disabled}
        className="mt-2 text-sm"
        onCommit={(v) => onChange({ notes: v })}
      />
    </li>
  )
}
