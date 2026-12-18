import { Trophy } from 'lucide-react'
import { useCallback } from 'react'
import { EmptyState, Loadable } from '../../components/progress/ProgressUi'
import { useLoad } from '../../components/progress/useLoad'
import { Card } from '../../components/ui'
import { analyticsApi } from '../../services/analytics'
import { RecordList } from './RecordList'

/** All stored personal records, newest first (not limited by the time filter). */
export default function RecordsTab() {
  const load = useCallback(() => analyticsApi.personalRecords({ limit: 200 }), [])
  const { data, error, loading } = useLoad('records', load)
  return (
    <Loadable loading={loading} error={error}>
      {() =>
        !data || data.length === 0 ? (
          <EmptyState icon={Trophy} title="No personal records yet">
            Records are set automatically when you finish a workout: heaviest weight, most reps at a weight, best
            set volume and estimated 1RM.
          </EmptyState>
        ) : (
          <Card className="p-4">
            <p className="text-xs text-muted">Estimated 1RM records use the Epley formula and are estimates.</p>
            <RecordList records={data} />
          </Card>
        )
      }
    </Loadable>
  )
}
