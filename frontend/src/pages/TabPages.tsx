import { Bot, Dumbbell, LineChart, ListChecks } from 'lucide-react'
import { ComingSoon } from '../components/ComingSoon'

export const WorkoutPage = () => (
  <ComingSoon icon={Dumbbell} title="Workout" phase="Phase 4"
    items={['Start a workout from a template or empty', 'Log weight, reps, RIR and RPE per set',
      'See your previous performance', 'Automatic rest timer', 'Offline logging and auto-save']} />
)

export const ProgramsPage = () => (
  <ComingSoon icon={ListChecks} title="Programs" phase="Phases 2 and 3"
    items={['Searchable exercise library', 'Build weekly or rotating programs', 'Rep ranges, sets, rest and supersets',
      'Program version history']} />
)

export const ProgressPage = () => (
  <ComingSoon icon={LineChart} title="Progress" phase="Phase 5"
    items={['Strength and estimated 1RM charts', 'Weekly volume per muscle group', 'Personal records',
      'Body weight and measurements']} />
)

export const CoachPage = () => (
  <ComingSoon icon={Bot} title="AI Coach" phase="Phases 6 to 8"
    items={['Chat about your real training data', 'Progressive overload recommendations',
      'Post-workout analysis', 'AI-generated programs you approve']} />
)
