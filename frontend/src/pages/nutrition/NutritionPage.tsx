import { Navigate, Route, Routes } from 'react-router'
import AddFoodPage from './AddFoodPage'
import DayView from './DayView'

/** Owns all routes under /nutrition. */
export default function NutritionPage() {
  return (
    <Routes>
      <Route index element={<DayView />} />
      <Route path="add" element={<AddFoodPage />} />
      <Route path="*" element={<Navigate to="/nutrition" replace />} />
    </Routes>
  )
}
