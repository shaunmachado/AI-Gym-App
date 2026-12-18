import { BookOpen } from 'lucide-react'
import { ComingSoon } from '../../components/ComingSoon'

/** Owns all routes under /exercises (reached from the Programs tab). */
export default function ExercisesPage() {
  return (
    <ComingSoon icon={BookOpen} title="Exercise library" phase="Phase 2"
      items={['Search and filter exercises', 'Exercise details and alternatives', 'Custom exercises']} />
  )
}
