import { ArrowLeft } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { LIBRARY_TABS, type LibraryTab } from '../../components/nutrition/library/links'
import { MyFoodsTab } from '../../components/nutrition/library/MyFoodsTab'
import { RecipeList } from '../../components/nutrition/library/RecipeList'
import { SavedFoodsTab } from '../../components/nutrition/library/SavedFoodsTab'
import { SavedMealList } from '../../components/nutrition/library/SavedMealList'
import { Segmented } from '../../components/nutrition/Segmented'

const isTab = (value: string | null): value is LibraryTab => LIBRARY_TABS.some((tab) => tab.value === value)

/** The user's food library: starred foods, hand-entered foods, recipes and saved meals. */
export default function LibraryPage() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('tab')
  const tab = isTab(requested) ? requested : 'saved'

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link
          to="/nutrition"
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
        // Switching tabs replaces the history entry, so Back leaves the library in one step.
        onChange={(next) => setParams(next === 'saved' ? {} : { tab: next }, { replace: true })}
      />

      {tab === 'saved' && <SavedFoodsTab />}
      {tab === 'foods' && <MyFoodsTab />}
      {tab === 'recipes' && <RecipeList />}
      {tab === 'meals' && <SavedMealList />}
    </div>
  )
}
