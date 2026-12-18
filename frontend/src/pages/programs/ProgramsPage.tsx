import { Route, Routes } from 'react-router'
import ProgramEditorPage from './ProgramEditorPage'
import ProgramListPage from './ProgramListPage'

/** Owns all routes under /programs. */
export default function ProgramsPage() {
  return (
    <Routes>
      <Route index element={<ProgramListPage />} />
      <Route path=":programId" element={<ProgramEditorPage />} />
    </Routes>
  )
}
