import { Navigate, Route, Routes } from 'react-router'
import { ExerciseHistoryPage } from './ExerciseHistoryPage'
import { HistoryDetailPage } from './HistoryDetailPage'
import { HistoryPage } from './HistoryPage'
import { WorkoutHome } from './WorkoutHome'

/** Owns all routes under /workout. */
export default function WorkoutPage() {
  return (
    <Routes>
      <Route index element={<WorkoutHome />} />
      <Route path="history" element={<HistoryPage />} />
      <Route path="history/:id" element={<HistoryDetailPage />} />
      <Route path="exercise/:exerciseId" element={<ExerciseHistoryPage />} />
      <Route path="*" element={<Navigate to="/workout" replace />} />
    </Routes>
  )
}
