import { Route, Routes } from 'react-router'
import ExerciseDetail from './ExerciseDetail'
import { EditExercisePage, NewExercisePage } from './ExerciseForm'
import ExerciseLibrary from './ExerciseLibrary'

/** Owns all routes under /exercises (reached from the Programs tab). */
export default function ExercisesPage() {
  return (
    <Routes>
      <Route index element={<ExerciseLibrary />} />
      <Route path="new" element={<NewExercisePage />} />
      <Route path=":id" element={<ExerciseDetail />} />
      <Route path=":id/edit" element={<EditExercisePage />} />
    </Routes>
  )
}
