import { useState } from 'react'
import { NavLink, Navigate, Route, Routes } from 'react-router'
import { RangeFilter } from '../../components/progress/ProgressUi'
import type { TimeRange } from '../../types/analytics'
import BodyTab from './BodyTab'
import ExercisesTab from './ExercisesTab'
import MusclesTab from './MusclesTab'
import OverviewTab from './OverviewTab'
import RecordsTab from './RecordsTab'

const TABS = [
  { to: '/progress', label: 'Overview' },
  { to: '/progress/exercises', label: 'Exercises' },
  { to: '/progress/muscles', label: 'Muscles' },
  { to: '/progress/records', label: 'Records' },
  { to: '/progress/body', label: 'Body' },
]

/** Owns all routes under /progress. The time filter is shared by every tab. */
export default function ProgressPage() {
  const [range, setRange] = useState<TimeRange>('30d')

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Progress</h1>
      <nav aria-label="Progress sections" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
        {TABS.map((tab) => (
          <NavLink
            key={tab.label}
            to={tab.to}
            end
            className={({ isActive }) =>
              `shrink-0 rounded-full px-4 py-2 text-sm font-medium transition ${
                isActive ? 'bg-accent/15 text-accent' : 'text-muted hover:text-neutral-100'
              }`
            }
          >
            {tab.label}
          </NavLink>
        ))}
      </nav>
      <RangeFilter value={range} onChange={setRange} />
      <Routes>
        <Route index element={<OverviewTab range={range} />} />
        <Route path="exercises" element={<ExercisesTab range={range} />} />
        <Route path="muscles" element={<MusclesTab range={range} />} />
        <Route path="records" element={<RecordsTab />} />
        <Route path="body" element={<BodyTab range={range} />} />
        <Route path="*" element={<Navigate to="/progress" replace />} />
      </Routes>
    </div>
  )
}
