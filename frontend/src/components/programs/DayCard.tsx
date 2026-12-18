import { ArrowDown, ArrowUp, Copy, Plus, Trash2 } from 'lucide-react'
import { useState, type DragEvent } from 'react'
import { moveItem, WEEKDAYS } from '../../services/programs'
import type { ScheduleType, Template, TemplateChanges, TemplateExerciseChanges } from '../../types/program'
import { Card } from '../ui'
import { ExerciseRow } from './ExerciseRow'
import { InlineText } from './InlineFields'

const iconButton =
  'grid size-10 place-items-center rounded-lg text-muted hover:bg-surface-2 hover:text-neutral-100 ' +
  'disabled:opacity-30 disabled:hover:bg-transparent'

export interface DayActions {
  update: (changes: TemplateChanges) => void
  duplicate: () => void
  remove: () => void
  addExercise: () => void
  updateExercise: (templateExerciseId: number, changes: TemplateExerciseChanges) => void
  removeExercise: (templateExerciseId: number) => void
  reorderExercises: (templateExerciseIds: number[]) => void
}

/**
 * One training day of a program: its schedule slot, name and exercises. Exercises can be
 * reordered by dragging the grip handle (mouse) or with the up/down buttons (touch, keyboard).
 */
export function DayCard({ template, scheduleType, index, count, disabled, actions }: {
  template: Template
  scheduleType: ScheduleType
  index: number
  count: number
  disabled: boolean
  actions: DayActions
}) {
  const [armed, setArmed] = useState<number | null>(null)
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)
  const exercises = [...template.exercises].sort((a, b) => a.position - b.position)
  const ids = exercises.map((e) => e.id)

  function reorder(from: number, to: number) {
    if (from === to) return
    actions.reorderExercises(moveItem(ids, from, to))
  }

  function resetDrag() {
    setArmed(null)
    setDragFrom(null)
    setDragOver(null)
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <InlineText
            key={`${template.id}-${template.name}`}
            label="Day name"
            value={template.name}
            required
            disabled={disabled}
            className="text-lg font-semibold"
            onCommit={(name) => name && actions.update({ name })}
          />
        </div>
        <button
          type="button"
          aria-label={`Duplicate ${template.name}`}
          className={iconButton}
          disabled={disabled}
          onClick={actions.duplicate}
        >
          <Copy size={18} aria-hidden />
        </button>
        <button
          type="button"
          aria-label={`Delete ${template.name}`}
          className={`${iconButton} hover:text-red-300`}
          disabled={disabled}
          onClick={() => {
            if (window.confirm(`Delete ${template.name}? Past workouts are kept.`)) actions.remove()
          }}
        >
          <Trash2 size={18} aria-hidden />
        </button>
      </div>

      {scheduleType === 'weekly' ? (
        <label className="flex items-center gap-3 text-sm">
          <span className="text-muted">Day</span>
          <select
            aria-label={`Weekday for ${template.name}`}
            value={template.day_of_week ?? ''}
            disabled={disabled}
            onChange={(e) => actions.update({ day_of_week: e.target.value === '' ? null : Number(e.target.value) })}
            className="h-11 flex-1 rounded-lg border border-line bg-surface-2 px-3 text-neutral-100 focus:border-accent focus:outline-none"
          >
            <option value="">Not scheduled</option>
            {WEEKDAYS.map((name, i) => (
              <option key={name} value={i + 1}>
                {name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="flex items-center gap-2 text-sm">
          <span className="flex-1 text-muted">
            Day {index + 1} of {count} in the rotation
          </span>
          <button
            type="button"
            aria-label={`Move ${template.name} earlier`}
            className={iconButton}
            disabled={disabled || index === 0}
            onClick={() => actions.update({ position: index - 1 })}
          >
            <ArrowUp size={18} aria-hidden />
          </button>
          <button
            type="button"
            aria-label={`Move ${template.name} later`}
            className={iconButton}
            disabled={disabled || index === count - 1}
            onClick={() => actions.update({ position: index + 1 })}
          >
            <ArrowDown size={18} aria-hidden />
          </button>
        </div>
      )}

      {exercises.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line p-4 text-center text-sm text-muted">
          No exercises yet.
        </p>
      ) : (
        <ol className="space-y-2" aria-label={`${template.name} exercises`}>
          {exercises.map((exercise, i) => (
            <ExerciseRow
              key={exercise.id}
              exercise={exercise}
              index={i}
              count={exercises.length}
              disabled={disabled}
              dragging={armed === i}
              dropTarget={dragOver === i && dragFrom !== null && dragFrom !== i}
              onChange={(changes) => actions.updateExercise(exercise.id, changes)}
              onRemove={() => actions.removeExercise(exercise.id)}
              onMove={(to) => reorder(i, to)}
              onArmDrag={(on) => setArmed(on ? i : null)}
              onDragStart={(event: DragEvent<HTMLLIElement>) => {
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', String(exercise.id))
                setDragFrom(i)
              }}
              onDragOver={(event) => {
                if (dragFrom === null) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setDragOver(i)
              }}
              onDrop={(event) => {
                event.preventDefault()
                if (dragFrom !== null) reorder(dragFrom, i)
                resetDrag()
              }}
              onDragEnd={resetDrag}
            />
          ))}
        </ol>
      )}

      <button
        type="button"
        disabled={disabled}
        onClick={actions.addExercise}
        className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-line text-sm
          text-accent hover:border-accent disabled:opacity-50"
      >
        <Plus size={16} aria-hidden /> Add exercise
      </button>
    </Card>
  )
}
