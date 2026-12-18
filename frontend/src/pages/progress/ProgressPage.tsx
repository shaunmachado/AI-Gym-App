import { LineChart } from 'lucide-react'
import { ComingSoon } from '../../components/ComingSoon'

/** Owns all routes under /progress. */
export default function ProgressPage() {
  return (
    <ComingSoon icon={LineChart} title="Progress" phase="Phase 5"
      items={['Strength and estimated 1RM charts', 'Weekly volume per muscle group', 'Personal records',
        'Body weight and measurements']} />
  )
}
