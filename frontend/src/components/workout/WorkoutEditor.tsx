import { Plus } from 'lucide-react'
import { useState } from 'react'
import type { WorkoutSync } from '../../pages/workout/sync'
import type { WeightUnit } from '../../types/api'
import type { WorkoutDetail, WorkoutExercise } from '../../types/workout'
import { ExercisePicker } from '../ExercisePicker'
import { ExerciseCard } from './ExerciseCard'

/** The editable list of exercises and sets, used by the live screen and for editing past workouts. */
export function WorkoutEditor({
  workout,
  sync,
  unit,
  onSetCompleted,
}: {
  workout: WorkoutDetail
  sync: WorkoutSync
  unit: WeightUnit
  onSetCompleted?: (restSeconds: number) => void
}) {
  const [adding, setAdding] = useState(false)
  const [replacing, setReplacing] = useState<WorkoutExercise | null>(null)

  return (
    <div className="space-y-3">
      {workout.exercises.length === 0 && (
        <p className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">
          No exercises yet. Add your first one.
        </p>
      )}
      {workout.exercises.map((exercise, index) => (
        <ExerciseCard
          key={exercise.id}
          exercise={exercise}
          sync={sync}
          unit={unit}
          defaultRest={workout.default_rest_seconds}
          isFirst={index === 0}
          isLast={index === workout.exercises.length - 1}
          onSetCompleted={onSetCompleted}
          onReplace={setReplacing}
        />
      ))}
      <button
        onClick={() => setAdding(true)}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-accent/50 font-semibold text-accent hover:bg-accent/10"
      >
        <Plus size={18} aria-hidden /> Add exercise
      </button>

      {adding && (
        <ExercisePicker
          allowCreate
          onClose={() => setAdding(false)}
          onSelect={(exercise) => {
            sync.addExercise(exercise)
            setAdding(false)
          }}
        />
      )}
      {replacing && (
        <ExercisePicker
          title={`Replace ${replacing.exercise_name}`}
          allowCreate
          onClose={() => setReplacing(null)}
          onSelect={(exercise) => {
            sync.replaceExercise(replacing.id, exercise)
            setReplacing(null)
          }}
        />
      )}
    </div>
  )
}
