import { Bot } from 'lucide-react'
import { ComingSoon } from '../components/ComingSoon'

export default function CoachPage() {
  return (
    <ComingSoon icon={Bot} title="AI Coach" phase="Phases 6 to 8"
      items={['Chat about your real training data', 'Progressive overload recommendations',
        'Post-workout analysis', 'AI-generated programs you approve']} />
  )
}
