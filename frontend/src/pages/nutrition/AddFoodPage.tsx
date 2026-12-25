import { ArrowLeft, PencilLine, ScanBarcode, Search, UtensilsCrossed } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'
import { BarcodeScanner } from '../../components/nutrition/BarcodeScanner'
import { FoodForm } from '../../components/nutrition/FoodForm'
import { FoodPortion } from '../../components/nutrition/FoodPortion'
import { FoodSearch } from '../../components/nutrition/FoodSearch'
import { type FoodFormValues, initialFoodValues } from '../../components/nutrition/foodValues'
import { shortName } from '../../components/nutrition/library/foodLabel'
import type { AddFoodState } from '../../components/nutrition/library/links'
import { SavedMealPicker } from '../../components/nutrition/library/SavedMealPicker'
import { isIsoDate, isMeal, mealForHour } from '../../components/nutrition/portion'
import { Card, ErrorText, SecondaryButton } from '../../components/ui'
import { ApiError } from '../../services/api'
import { nutritionApi } from '../../services/nutrition'
import type { Food } from '../../types/nutrition'
import { todayIso } from '../../utils/dates'

type Mode = 'search' | 'scan' | 'create' | 'meals'

type Step =
  | { kind: 'choose'; mode: Mode }
  // A food handed over by the library. It is asked for again before its portion step: what was handed
  // over can be old (history keeps it, and a recipe can have been edited since), and it may be gone.
  | { kind: 'open'; food: Food; state: 'loading' | 'gone' | { error: string } }
  | { kind: 'portion'; food: Food }
  | { kind: 'create'; initial: FoodFormValues; notice?: string; back: Step }

/** The step with the star of the food it holds set, when it holds that food: on its portion step, or
 * on the portion step the fix form goes back to. */
function withStar(step: Step, foodId: number, saved: boolean): Step {
  if (step.kind === 'portion' && step.food.id === foodId) return { ...step, food: { ...step.food, is_saved: saved } }
  if (step.kind === 'create') {
    const back = withStar(step.back, foodId, saved)
    return back === step.back ? step : { ...step, back }
  }
  return step
}

/** The barcode lookup in scan mode. The camera only runs while there is none: after a lookup
 * it stays off until the user asks to scan again, or the same code would be read and looked up in a loop. */
type Lookup = { state: 'none' } | { state: 'busy'; barcode: string } | { state: 'failed'; barcode: string; message: string }

const SCAN_STEP: Step = { kind: 'choose', mode: 'scan' }

// `label` is the accessible name; `short` is what fits under the icon when four sit in a row on a phone.
const MODES: { mode: Mode; label: string; short: string; icon: typeof Search }[] = [
  { mode: 'scan', label: 'Scan barcode', short: 'Scan', icon: ScanBarcode },
  { mode: 'search', label: 'Search', short: 'Search', icon: Search },
  { mode: 'create', label: 'Create food', short: 'Create', icon: PencilLine },
  { mode: 'meals', label: 'Saved meals', short: 'Meals', icon: UtensilsCrossed },
]

/** Add a food to the diary: scan a barcode, search, or enter a food by hand, then pick the portion. */
export default function AddFoodPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const date = isIsoDate(params.get('date')) ? (params.get('date') as string) : todayIso()
  const requestedMeal = params.get('meal')
  const meal = isMeal(requestedMeal) ? requestedMeal : mealForHour(new Date().getHours())
  const dayUrl = date === todayIso() ? '/nutrition' : `/nutrition?date=${date}`
  const state = useLocation().state as AddFoodState | null
  const fromDay = state?.fromDay === true
  // Opened from the day, the day is one step back in history: returning to it, not adding a second
  // copy, lets the phone's Back button leave the diary. Opened directly, the day takes this screen's place.
  const backToDay = () => (fromDay ? navigate(-1) : navigate(dayUrl, { replace: true }))

  // The library opens this screen with a food already chosen: start on that food, not on choosing one.
  const [step, setStep] = useState<Step>(() =>
    state?.food ? { kind: 'open', food: state.food, state: 'loading' } : { kind: 'choose', mode: 'search' },
  )
  const opening = step.kind === 'open' && step.state === 'loading' ? step.food.id : null
  useEffect(() => {
    if (opening == null) return
    let left = false
    // Only while the screen still waits for this food: the user can have chosen something else in the meantime.
    const settle = (next: (current: Extract<Step, { kind: 'open' }>) => Step) =>
      setStep((current) => (!left && current.kind === 'open' && current.food.id === opening ? next(current) : current))
    nutritionApi.food(opening).then(
      (food) => settle(() => ({ kind: 'portion', food })),
      (err) =>
        settle((current) => ({
          ...current,
          state:
            err instanceof ApiError && err.status === 404
              ? 'gone'
              : { error: err instanceof ApiError ? err.message : 'Could not load this food' },
        })),
    )
    return () => {
      left = true
    }
  }, [opening])
  // A star given in the results or on the portion step belongs to the food this screen holds, so that
  // the food still has it after the fix form, and loses it again if the API refuses it later.
  const starChanged = (foodId: number, saved: boolean) => setStep((current) => withStar(current, foodId, saved))
  const [lookup, setLookup] = useState<Lookup>({ state: 'none' })
  const [typedBarcode, setTypedBarcode] = useState('')
  // Only the newest lookup may change the screen: one that is still running when the user
  // moves on (another mode, another code, another page) is dropped when it returns.
  const lookupId = useRef(0)
  useEffect(
    () => () => {
      lookupId.current += 1
    },
    [],
  )

  async function lookUpBarcode(barcode: string) {
    if (lookup.state === 'busy' && lookup.barcode === barcode) return // this code is already being looked up
    const id = ++lookupId.current
    setLookup({ state: 'busy', barcode })
    try {
      const food = await nutritionApi.foodByBarcode(barcode)
      if (id !== lookupId.current) return
      setLookup({ state: 'none' })
      setStep({ kind: 'portion', food })
    } catch (err) {
      if (id !== lookupId.current) return
      if (err instanceof ApiError && err.status === 404) {
        const notFound = `We couldn't find this product (${barcode}).`
        setLookup({ state: 'failed', barcode, message: notFound })
        setStep({
          kind: 'create',
          initial: initialFoodValues(null, barcode),
          notice: `${notFound} Enter it from the label and it will be saved as your food.`,
          back: SCAN_STEP,
        })
        return
      }
      const message =
        err instanceof ApiError && err.status === 503
          ? 'The food database is not answering right now. Try again in a minute, or enter the food by hand.'
          : err instanceof ApiError
            ? err.message
            : 'Could not look up that barcode'
      setLookup({ state: 'failed', barcode, message })
    }
  }

  const choose = (mode: Mode) => {
    lookupId.current += 1
    setLookup({ state: 'none' })
    if (mode === 'create') setStep({ kind: 'create', initial: initialFoodValues(), back: { kind: 'choose', mode: 'search' } })
    else setStep({ kind: 'choose', mode })
  }
  const activeMode = step.kind === 'choose' ? step.mode : step.kind === 'create' ? 'create' : null

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link
          to={dayUrl}
          replace
          onClick={(event) => {
            // Opened from the day, the arrow steps back to it instead of putting a second copy in history.
            if (!fromDay) return
            event.preventDefault()
            navigate(-1)
          }}
          aria-label="Back to the day"
          className="grid h-11 w-11 place-items-center rounded-xl text-muted hover:bg-surface-2"
        >
          <ArrowLeft size={22} aria-hidden />
        </Link>
        <h1 className="text-2xl font-bold">Add food</h1>
      </div>

      {step.kind !== 'portion' && step.kind !== 'open' && (
        <div role="group" aria-label="How to add" className="grid grid-cols-4 gap-2">
          {MODES.map(({ mode, label, short, icon: Icon }) => (
            <button
              key={mode}
              onClick={() => choose(mode)}
              aria-pressed={activeMode === mode}
              aria-label={label}
              className={`flex h-20 flex-col items-center justify-center gap-1.5 rounded-2xl border text-sm font-medium ${
                activeMode === mode ? 'border-accent bg-accent/10 text-accent' : 'border-line text-neutral-200'
              }`}
            >
              <Icon size={24} aria-hidden />
              {short}
            </button>
          ))}
        </div>
      )}

      {step.kind === 'choose' && step.mode === 'scan' && (
        <Card className="space-y-4">
          {lookup.state === 'busy' && (
            <p role="status" className="text-muted">
              Looking up {lookup.barcode}…
            </p>
          )}
          {lookup.state === 'failed' && (
            <div className="space-y-3">
              <ErrorText>{lookup.message}</ErrorText>
              <SecondaryButton
                className="w-full"
                onClick={() => setStep({ kind: 'create', initial: initialFoodValues(null, lookup.barcode), back: SCAN_STEP })}
              >
                Enter the food by hand
              </SecondaryButton>
            </div>
          )}
          <BarcodeScanner
            paused={lookup.state !== 'none'}
            typed={typedBarcode}
            onTypedChange={setTypedBarcode}
            onDetected={lookUpBarcode}
            onScanAgain={lookup.state === 'failed' ? () => setLookup({ state: 'none' }) : undefined}
          />
        </Card>
      )}

      {step.kind === 'choose' && step.mode === 'search' && (
        <FoodSearch
          onPick={(food) => setStep({ kind: 'portion', food })}
          onStar={starChanged}
          onCreate={(name) =>
            setStep({ kind: 'create', initial: { ...initialFoodValues(), name }, back: { kind: 'choose', mode: 'search' } })
          }
        />
      )}

      {step.kind === 'choose' && step.mode === 'meals' && <SavedMealPicker date={date} initialMeal={meal} onLogged={backToDay} />}

      {step.kind === 'create' && (
        <Card className="space-y-4">
          {step.notice && (
            <p role="status" className="rounded-lg bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
              {step.notice}
            </p>
          )}
          <FoodForm
            key={JSON.stringify(step.initial)}
            initial={step.initial}
            onSaved={(food) => setStep({ kind: 'portion', food })}
            onCancel={() => setStep(step.back)}
          />
        </Card>
      )}

      {step.kind === 'open' && (
        <Card className="space-y-4">
          {step.state === 'loading' ? (
            <p className="text-muted">Loading…</p>
          ) : step.state === 'gone' ? (
            <p role="status" className="break-words text-neutral-200">
              {shortName(step.food.name)} no longer exists. It may have been deleted.
            </p>
          ) : (
            <>
              <ErrorText>{step.state.error}</ErrorText>
              <SecondaryButton onClick={() => setStep({ ...step, state: 'loading' })} className="w-full">
                Try again
              </SecondaryButton>
            </>
          )}
          <SecondaryButton onClick={() => setStep({ kind: 'choose', mode: 'search' })} className="w-full">
            Choose a different food
          </SecondaryButton>
        </Card>
      )}

      {step.kind === 'portion' && (
        <Card>
          <FoodPortion
            food={step.food}
            date={date}
            initialMeal={meal}
            onLogged={backToDay}
            onStar={(saved) => starChanged(step.food.id, saved)}
            onFix={() =>
              setStep({
                kind: 'create',
                initial: initialFoodValues(step.food),
                notice: 'Fill in what is missing from the label. This saves a copy as your own food.',
                back: step,
              })
            }
          />
          <SecondaryButton onClick={() => setStep({ kind: 'choose', mode: 'search' })} className="mt-4 w-full">
            Choose a different food
          </SecondaryButton>
        </Card>
      )}
    </div>
  )
}
