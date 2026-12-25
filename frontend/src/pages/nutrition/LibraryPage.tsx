import { ArrowLeft } from 'lucide-react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { LIBRARY_TABS, type LibraryState, type LibraryTab } from '../../components/nutrition/library/links'
import { MyFoodsTab } from '../../components/nutrition/library/MyFoodsTab'
import { RecipeList } from '../../components/nutrition/library/RecipeList'
import { SavedFoodsTab } from '../../components/nutrition/library/SavedFoodsTab'
import { SavedMealList } from '../../components/nutrition/library/SavedMealList'
import { Segmented } from '../../components/nutrition/Segmented'

const isTab = (value: string | null): value is LibraryTab => LIBRARY_TABS.some((tab) => tab.value === value)

/** The user's food library: starred foods, hand-entered foods, recipes and saved meals. */
export default function LibraryPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const fromDay = (location.state as LibraryState | null)?.fromDay === true
  const requested = params.get('tab')
  const tab = isTab(requested) ? requested : 'saved'

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link
          to="/nutrition"
          replace
          onClick={(event) => {
            // Opened from the diary, the arrow steps back to the day that was on screen. Opened directly, the
            // diary takes the library's place. Either way the phone's Back button does not reopen the library.
            if (!fromDay) return
            event.preventDefault()
            navigate(-1)
          }}
          aria-label="Back to the food diary"
          className="grid h-11 w-11 place-items-center rounded-xl text-muted hover:bg-surface-2"
        >
          <ArrowLeft size={22} aria-hidden />
        </Link>
        <h1 className="text-2xl font-bold">Food library</h1>
      </div>

      <Segmented
        label="Library section"
        value={tab}
        options={LIBRARY_TABS}
        // Switching tabs replaces the history entry, so Back leaves the library in one step. The new entry
        // keeps the state of the old one: the library is still the one that was opened from the diary.
        onChange={(next) => setParams(next === 'saved' ? {} : { tab: next }, { replace: true, state: location.state })}
      />

      {tab === 'saved' && <SavedFoodsTab />}
      {tab === 'foods' && <MyFoodsTab />}
      {tab === 'recipes' && <RecipeList />}
      {tab === 'meals' && <SavedMealList />}
    </div>
  )
}
