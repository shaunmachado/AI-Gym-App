import { Navigate, Route, Routes } from 'react-router'
import AddFoodPage from './AddFoodPage'
import DayView from './DayView'
import LibraryPage from './LibraryPage'
import MealEditorPage from './MealEditorPage'
import RecipeEditorPage from './RecipeEditorPage'

/** Owns all routes under /nutrition. */
export default function NutritionPage() {
  return (
    <Routes>
      <Route index element={<DayView />} />
      <Route path="add" element={<AddFoodPage />} />
      <Route path="library" element={<LibraryPage />} />
      <Route path="recipes/new" element={<RecipeEditorPage />} />
      <Route path="recipes/:recipeId" element={<RecipeEditorPage />} />
      <Route path="meals/new" element={<MealEditorPage />} />
      <Route path="meals/:mealId" element={<MealEditorPage />} />
      <Route path="*" element={<Navigate to="/nutrition" replace />} />
    </Routes>
  )
}
