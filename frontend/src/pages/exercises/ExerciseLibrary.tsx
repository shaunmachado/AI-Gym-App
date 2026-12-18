import { Archive, ChevronRight, Plus, Search, SlidersHorizontal } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Chip, SelectField } from '../../components/exercises/controls'
import { ErrorText, SecondaryButton } from '../../components/ui'
import { ApiError } from '../../services/api'
import { exercisesApi, labelize } from '../../services/exercises'
import type { ExerciseFilters, ExerciseSummary, Mechanics, MuscleGroup } from '../../types/exercise'
import { CATEGORIES, MECHANICS, MOVEMENT_PATTERNS, PAGE_SIZE } from './options'

interface Loaded {
  key: string
  items: ExerciseSummary[]
  total: number
  error: string | null
}

/** Filters live in the URL, so going back from a detail screen keeps them. */
function filtersFrom(params: URLSearchParams): ExerciseFilters {
  const mine = params.get('mine') === '1'
  return {
    q: params.get('q') || undefined,
    muscle: params.get('muscle') || undefined,
    category: (params.get('category') || undefined) as ExerciseFilters['category'],
    movement_pattern: (params.get('pattern') || undefined) as ExerciseFilters['movement_pattern'],
    mechanics: (params.get('mechanics') || undefined) as Mechanics | undefined,
    custom_only: mine || undefined,
    include_archived: (mine && params.get('archived') === '1') || undefined,
  }
}

export default function ExerciseLibrary() {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [muscles, setMuscles] = useState<MuscleGroup[]>([])
  const [showFilters, setShowFilters] = useState(false)
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)

  const filters = useMemo(() => filtersFrom(params), [params])
  const key = JSON.stringify(filters)
  const loading = loaded?.key !== key

  function setParam(name: string, value: string | null) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(name, value)
        else next.delete(name)
        if (name === 'mine' && !value) next.delete('archived')
        return next
      },
      { replace: true },
    )
  }

  useEffect(() => {
    exercisesApi.muscleGroups().then(setMuscles).catch(() => setMuscles([]))
  }, [])

  // Debounce typing into the URL.
  useEffect(() => {
    const handle = setTimeout(() => {
      if ((params.get('q') ?? '') !== query.trim()) setParam('q', query.trim() || null)
    }, 250)
    return () => clearTimeout(handle)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to typing
  }, [query])

  useEffect(() => {
    let cancelled = false
    exercisesApi
      .list({ ...filters, limit: PAGE_SIZE, offset: 0 })
      .then((page) => !cancelled && setLoaded({ key, items: page.items, total: page.total, error: null }))
      .catch((err: unknown) => {
        if (cancelled) return
        const message = err instanceof ApiError ? err.message : 'Could not load exercises'
        setLoaded({ key, items: [], total: 0, error: message })
      })
    return () => {
      cancelled = true
    }
  }, [key, filters])

  async function loadMore() {
    if (!loaded) return
    setLoadingMore(true)
    try {
      const page = await exercisesApi.list({ ...filters, limit: PAGE_SIZE, offset: loaded.items.length })
      setLoaded((current) =>
        current && current.key === key ? { ...current, items: [...current.items, ...page.items], total: page.total } : current,
      )
    } catch {
      setLoaded((current) => current && { ...current, error: 'Could not load more exercises' })
    } finally {
      setLoadingMore(false)
    }
  }

  const activeFilterCount = [filters.muscle, filters.category, filters.movement_pattern].filter(Boolean).length
  const muscleName = (slug: string) => muscles.find((m) => m.slug === slug)?.name ?? labelize(slug)

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Exercises</h1>
        <Link
          to="/exercises/new"
          className="flex h-10 items-center gap-1.5 rounded-xl bg-accent px-3.5 text-sm font-semibold text-black hover:bg-accent-strong"
        >
          <Plus size={16} aria-hidden /> New
        </Link>
      </div>

      <div className="flex gap-2">
        <label className="relative block flex-1">
          <Search size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="search"
            aria-label="Search exercises"
            placeholder="Search exercises"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-12 w-full rounded-xl border border-line bg-surface-2 pr-4 pl-10 focus:border-accent focus:outline-none"
          />
        </label>
        <button
          type="button"
          aria-expanded={showFilters}
          aria-label="Filters"
          onClick={() => setShowFilters((v) => !v)}
          className={`relative grid size-12 place-items-center rounded-xl border ${
            showFilters || activeFilterCount ? 'border-accent text-accent' : 'border-line text-neutral-300'
          }`}
        >
          <SlidersHorizontal size={18} aria-hidden />
          {activeFilterCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-accent text-xs font-bold text-black">
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
        <Chip active={!!filters.custom_only} onClick={() => setParam('mine', filters.custom_only ? null : '1')}>
          My exercises
        </Chip>
        <Chip active={!filters.mechanics} onClick={() => setParam('mechanics', null)}>
          All types
        </Chip>
        {MECHANICS.map((m) => (
          <Chip key={m} active={filters.mechanics === m} onClick={() => setParam('mechanics', filters.mechanics === m ? null : m)}>
            {labelize(m)}
          </Chip>
        ))}
        {filters.custom_only && (
          <Chip active={!!filters.include_archived} onClick={() => setParam('archived', filters.include_archived ? null : '1')}>
            Show archived
          </Chip>
        )}
      </div>

      {showFilters && (
        <div className="grid gap-3 rounded-2xl border border-line bg-surface-1 p-4">
          <SelectField id="filter-muscle" label="Muscle group" value={filters.muscle ?? ''} onChange={(e) => setParam('muscle', e.target.value || null)}>
            <option value="">Any muscle</option>
            {muscles.map((m) => (
              <option key={m.slug} value={m.slug}>{m.name}</option>
            ))}
          </SelectField>
          <SelectField id="filter-category" label="Equipment type" value={filters.category ?? ''} onChange={(e) => setParam('category', e.target.value || null)}>
            <option value="">Any equipment</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{labelize(c)}</option>
            ))}
          </SelectField>
          <SelectField id="filter-pattern" label="Movement pattern" value={filters.movement_pattern ?? ''} onChange={(e) => setParam('pattern', e.target.value || null)}>
            <option value="">Any movement</option>
            {MOVEMENT_PATTERNS.map((p) => (
              <option key={p} value={p}>{labelize(p)}</option>
            ))}
          </SelectField>
          {activeFilterCount > 0 && (
            <SecondaryButton
              type="button"
              onClick={() =>
                setParams((current) => {
                  const next = new URLSearchParams(current)
                  ;['muscle', 'category', 'pattern'].forEach((name) => next.delete(name))
                  return next
                }, { replace: true })
              }
            >
              Clear filters
            </SecondaryButton>
          )}
        </div>
      )}

      {loaded?.error && <ErrorText>{loaded.error}</ErrorText>}

      <p className="text-sm text-muted" aria-live="polite">
        {loading ? 'Loading…' : `${loaded?.total ?? 0} exercise${loaded?.total === 1 ? '' : 's'}`}
      </p>

      {!loading && loaded && loaded.items.length === 0 && !loaded.error && (
        <div className="rounded-2xl border border-dashed border-line p-6 text-center text-sm text-muted">
          {filters.custom_only ? (
            <>
              You have no custom exercises yet.{' '}
              <Link to="/exercises/new" className="text-accent hover:underline">Create one</Link>
            </>
          ) : (
            'No exercises match these filters.'
          )}
        </div>
      )}

      {loaded && loaded.items.length > 0 && (
        <ul className={`divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface-1 ${loading ? 'opacity-60' : ''}`}>
          {loaded.items.map((exercise) => (
            <li key={exercise.id}>
              <Link to={`/exercises/${exercise.id}`} className="flex items-center gap-3 px-4 py-3.5 hover:bg-surface-2">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-medium">
                    <span className="truncate">{exercise.name}</span>
                    {exercise.is_custom && <span className="shrink-0 rounded bg-accent/15 px-1.5 text-[11px] text-accent">Custom</span>}
                    {exercise.is_archived && <Archive size={14} className="shrink-0 text-muted" aria-label="Archived" />}
                  </p>
                  <p className="truncate text-xs text-muted">
                    {labelize(exercise.category)} · {exercise.primary_muscles.map(muscleName).join(', ')}
                  </p>
                </div>
                <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {!loading && loaded && loaded.items.length < loaded.total && (
        <SecondaryButton type="button" className="w-full" onClick={loadMore} disabled={loadingMore}>
          {loadingMore ? 'Loading…' : `Load more (${loaded.total - loaded.items.length} left)`}
        </SecondaryButton>
      )}
    </div>
  )
}
