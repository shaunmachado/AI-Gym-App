import { Dumbbell } from 'lucide-react'
import { ComingSoon } from '../../components/ComingSoon'

/** Owns all routes under /workout. */
export default function WorkoutPage() {
  return (
    <ComingSoon icon={Dumbbell} title="Workout" phase="Phase 4"
      items={['Start a workout from a template or empty', 'Log weight, reps, RIR and RPE per set',
        'See your previous performance', 'Automatic rest timer', 'Offline logging and auto-save']} />
  )
}
