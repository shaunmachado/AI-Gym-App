import type {
  DayLog,
  Food,
  FoodCreate,
  FoodUpdate,
  LogEntry,
  LogEntryCreate,
  LogEntryUpdate,
  NutritionSummary,
  Targets,
} from '../types/nutrition'
import { request } from './api'
import { toQuery } from './query'

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) })

export const nutritionApi = {
  /** 404 when no product has this code, 503 when Open Food Facts is unavailable. */
  foodByBarcode: (barcode: string) => request<Food>(`/nutrition/foods/barcode/${encodeURIComponent(barcode)}`),
  /** Without a query: the user's recently logged foods. */
  searchFoods: (q = '', limit = 20) => request<Food[]>(`/nutrition/foods${toQuery({ q: q.trim(), limit })}`),
  createFood: (food: FoodCreate) => request<Food>('/nutrition/foods', json('POST', food)),
  updateFood: (id: number, changes: FoodUpdate) => request<Food>(`/nutrition/foods/${id}`, json('PATCH', changes)),
  deleteFood: (id: number) => request<void>(`/nutrition/foods/${id}`, { method: 'DELETE' }),

  day: (date: string) => request<DayLog>(`/nutrition/log${toQuery({ date })}`),
  addEntry: (entry: LogEntryCreate) => request<LogEntry>('/nutrition/log', json('POST', entry)),
  updateEntry: (id: number, changes: LogEntryUpdate) => request<LogEntry>(`/nutrition/log/${id}`, json('PATCH', changes)),
  deleteEntry: (id: number) => request<void>(`/nutrition/log/${id}`, { method: 'DELETE' }),

  /** `end` is the last day, as the device's date: left out, the API would use the server's UTC date. */
  summary: (end: string, days = 7) => request<NutritionSummary>(`/nutrition/summary${toQuery({ days, end })}`),
  targets: () => request<Targets>('/nutrition/targets'),
  setTargets: (targets: Targets) => request<Targets>('/nutrition/targets', json('PUT', targets)),
}
