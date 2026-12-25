import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { ProtectedRoute } from './components/ProtectedRoute'
import { AppLayout } from './layouts/AppLayout'
import { LoginPage, RegisterPage } from './pages/AuthPages'
import CoachPage from './pages/CoachPage'
import ExercisesPage from './pages/exercises/ExercisesPage'
import { HomePage } from './pages/HomePage'
import NutritionPage from './pages/nutrition/NutritionPage'
import ProgramsPage from './pages/programs/ProgramsPage'
import ProgressPage from './pages/progress/ProgressPage'
import WorkoutPage from './pages/workout/WorkoutPage'
import { AuthProvider } from './stores/AuthProvider'

// Each feature area owns its own sub-routes inside its page component (note the /*).
export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route element={<ProtectedRoute />}>
            <Route element={<AppLayout />}>
              <Route index element={<HomePage />} />
              <Route path="workout/*" element={<WorkoutPage />} />
              <Route path="programs/*" element={<ProgramsPage />} />
              <Route path="exercises/*" element={<ExercisesPage />} />
              <Route path="progress/*" element={<ProgressPage />} />
              <Route path="nutrition/*" element={<NutritionPage />} />
              <Route path="coach" element={<CoachPage />} />
            </Route>
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
