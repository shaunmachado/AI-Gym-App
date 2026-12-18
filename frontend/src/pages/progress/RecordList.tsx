import { Trophy } from 'lucide-react'
import { describeRecord, formatShortDate, RECORD_LABELS } from '../../services/analytics'
import type { PersonalRecord } from '../../types/analytics'

export function RecordList({ records }: { records: PersonalRecord[] }) {
  return (
    <ul className="divide-y divide-line">
      {records.map((record) => (
        <li key={record.id} className="flex items-center gap-3 py-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent">
            <Trophy size={16} aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{record.exercise_name}</p>
            <p className="text-xs text-muted">
              {RECORD_LABELS[record.record_type]}
              {record.is_estimate && ' (estimate)'}
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm font-semibold tabular-nums">{describeRecord(record)}</p>
            <p className="text-xs text-muted">{formatShortDate(record.achieved_at)}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}
