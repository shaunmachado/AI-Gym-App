import { ListChecks } from 'lucide-react'
import { ComingSoon } from '../../components/ComingSoon'

/** Owns all routes under /programs. */
export default function ProgramsPage() {
  return (
    <ComingSoon icon={ListChecks} title="Programs" phase="Phase 3"
      items={['Build weekly or rotating programs', 'Rep ranges, sets, rest and supersets', 'Program version history']} />
  )
}
