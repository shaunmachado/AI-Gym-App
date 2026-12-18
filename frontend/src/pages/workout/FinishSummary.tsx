import { Trophy } from 'lucide-react'
import { Link } from 'react-router'
import { Button, Card } from '../../components/ui'
import { formatDuration, formatSet } from '../../components/workout/format'
import { labelize } from '../../services/exercises'
import type { WorkoutFinishResult } from '../../types/workout'
import { formatWeight } from '../../utils/units'

/** Shown right after a workout is finished. */
export function FinishSummary({ result, onDone }: { result: WorkoutFinishResult; onDone: () => void }) {
  const names = new Map(result.exercises.map((e) => [e.exercise_id, e.exercise_name]))
  return (
    <div className="space-y-4">
      <div className="pt-2 text-center">
        <p className="text-sm text-accent">Workout complete</p>
        <h1 className="text-2xl font-bold">{result.name}</h1>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          ['Duration', formatDuration(result.duration_seconds)],
          ['Sets', String(result.completed_sets)],
          ['Volume', formatWeight(result.volume, result.volume_unit)],
        ].map(([label, value]) => (
          <Card key={label} className="p-3">
            <p className="text-xs text-muted">{label}</p>
            <p className="text-lg font-semibold tabular-nums">{value}</p>
          </Card>
        ))}
      </div>

      {result.new_personal_records.length > 0 && (
        <Card>
          <h2 className="mb-2 flex items-center gap-2 font-semibold">
            <Trophy size={18} className="text-amber-300" aria-hidden /> New personal records
          </h2>
          <ul className="space-y-1 text-sm">
            {result.new_personal_records.map((record) => (
              <li key={`${record.workout_set_id}-${record.record_type}`}>
                {names.get(record.exercise_id)} · {labelize(record.record_type)}:{' '}
                {formatWeight(record.value, record.weight_unit ?? undefined)}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card>
        <ul className="space-y-2 text-sm">
          {result.exercises.map((exercise) => {
            const done = exercise.sets.filter((s) => s.is_completed)
            return (
              <li key={exercise.id} className="flex justify-between gap-3">
                <span className="truncate">{exercise.exercise_name}</span>
                <span className="shrink-0 text-muted tabular-nums">
                  {done.length ? done.map((s) => formatSet(s, result.volume_unit)).join(', ') : 'no sets'}
                </span>
              </li>
            )
          })}
        </ul>
      </Card>

      <Button onClick={onDone}>Done</Button>
      <Link to={`/workout/history/${result.id}`} className="block text-center text-sm text-muted hover:text-accent">
        View in history
      </Link>
    </div>
  )
}
