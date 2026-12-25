# Development checklist

Tracks what is built and what is next, by roadmap phase (see Section 13 of the spec).

## Phase 1: Project foundation (done)

- [x] Repository layout, `.env.example`, git-ignored `.env`
- [x] Settings from environment variables (`backend/app/config.py`), required strong JWT secret
- [x] PostgreSQL via docker-compose (pgvector image, test database created automatically)
- [x] SQLAlchemy models for all spec tables, plus `refresh_tokens` and `exercise_alternatives`
- [x] Alembic configured; initial migration; test that models and migrations match
- [x] FastAPI app with CORS, domain error handling, OpenAPI docs, `/api/v1/health`
- [x] Auth: register, login, refresh (rotation and reuse detection), logout
- [x] Current user: `GET/PATCH /users/me`, `GET/PATCH /users/me/preferences`, `GET/PUT /users/me/goals`
- [x] Exercise library seed: 19 muscle groups, 41 exercises, alternatives (`python -m app.seed`)
- [x] React + TypeScript PWA shell: login, register, session restore, goal picker, 5-tab navigation
- [x] Backend tests (pytest, real PostgreSQL) and frontend tests (Vitest)

## Phase 2: Exercise management (done)

- [x] `GET /exercises` with search, filters (muscle and role, category, movement pattern, mechanics, equipment) and pagination; `GET /muscle-groups`
- [x] `POST/PATCH /exercises` for custom exercises (owner only; archive instead of delete)
- [x] `GET /exercises/{id}` with muscles and alternatives (private exercises never leak through alternatives)
- [x] Per-exercise preferences and progression parameters: `GET/PUT /exercises/{id}/preference`, `GET /exercise-preferences`
- [x] Exercise library, detail and custom exercise screens

## Phase 3: Program builder (done)

- [x] Programs: create, edit, archive and restore, activate (one active), duplicate, version history
- [x] Program versions: edits to a version already used by a workout go to a new version
- [x] Templates (training days): create, edit, duplicate, delete; exercises with sets, rep range, rest, supersets, notes; reorder
- [x] `GET /programs/active/next-workout` for weekly and rotating schedules
- [x] Program list and editor screens with drag-and-drop (desktop) and up/down reordering (touch)

## Phase 4: Workout tracking (done)

- [x] Start from a template (targets snapshotted) or empty; idempotent `client_id`; one active workout at a time
- [x] Sets (warm-up, working, drop, failure, back-off, AMRAP), optional RIR/RPE, notes; add/remove/reorder/replace exercises
- [x] Previous performance per exercise; pause/resume with correct duration; finish with summary
- [x] Auto-save, local copy and offline queue; restores after refresh
- [x] History with search and filters, detail, edit, repeat, delete; exercise history; CSV/JSON export

## Phase 5: Analytics (done)

- [x] Volume, Epley estimated 1RM (labelled, limited to 1-12 reps), average working weight, improvement %, frequency
- [x] Personal records stored when a workout is finished and rebuilt when past workouts are edited or deleted
- [x] Weekly muscle-group volume, direct and indirect, with balance notes
- [x] Body measurements and body weight trend with 7-day rolling average
- [x] Progress screen (Overview, Exercises, Muscles, Records, Body) with time filters; Home dashboard
- [x] End-to-end acceptance test (spec Section 14, steps 1-9 and 14) in `backend/tests/test_acceptance.py`

## Calorie tracking (done, not in the original roadmap)

- [x] Barcode lookup through Open Food Facts, cached for 30 days, with the ODbL credit shown in the app
- [x] Barcode scanner: live camera, or a picture that is chosen, pasted or dropped (works without a camera and without HTTPS), or typed digits
- [x] Food diary by day and meal slot; portions in grams, millilitres or servings; calories, protein, carbs and fat per entry and per day (fiber, sugar, saturated fat and sodium are kept per food and shown when picking a portion)
- [x] Daily calorie and macro targets
- [x] Foods entered by hand: create, edit, delete (archived, so the diary keeps its history)
- [x] Saved (starred) foods
- [x] Recipes: ingredients, servings, optional cooked weight; logged as one food; recipes inside recipes
- [x] Saved meals: built by hand or saved from a meal slot in the diary; logged in one go
- [x] AI Coach reads a computed summary of the food log, targets and goals
- [x] `npm run dev:phone`: HTTPS on the home network for trying the camera scanner on a phone
- [ ] Not built: nutrition charts on the Progress screen, copying a whole day, water and micronutrient tracking, text search of the full Open Food Facts database (search covers foods already looked up or entered)

## Not built yet from Phases 2-5

- [ ] History calendar view and side-by-side comparison of two workouts (spec 3.5)
- [ ] Progress photo uploads (spec 4.3)
- [ ] Touch drag-and-drop for reordering (up/down buttons work on phones)
- [ ] Home "Start workout" goes to the Workout tab rather than starting directly
- [ ] shadcn/ui is not used yet; components are hand-rolled with Tailwind

## Later phases

- [ ] Phase 6: Claude API integration, tool calling, chat
- [ ] Phase 7: progression recommendations with validation, post-workout analysis (completes acceptance steps 10-13)
- [x] Phase 8 (part): pgvector RAG over a curated, cited knowledge base (`knowledge_base/`), local embeddings, `/ai/knowledge/*` endpoints, AI Coach question screen
- [ ] Phase 8 (rest): AI memory (view, edit, delete), retrieval over the user's own training notes, RAG inside the Phase 6 chat
- [ ] Phase 9: recovery tracking, weekly reports, natural-language logging
- [ ] Phase 10: rate limiting, production Docker images, deployment

## Known follow-ups

- Rate limiting on login and register (Section 11) is not in place yet; planned with Phase 10 hardening, or earlier if the API is exposed publicly.
- Barcode lookups are not rate limited per user either. Open Food Facts allows about 15 product reads a minute per IP address; the 30-day cache keeps a single household far below that, but a shared deployment would need a limiter.
- The sample barcode pictures in `docs/sample-barcodes` were drawn with a one-off script that is not in the repository.
- Profile endpoints take metric values (`height_cm`, `*_weight_kg`); the frontend converts from the user's display units when the profile screen is built.
- Food tab, small things left after two review rounds (none loses data):
  - The phone's Back button with a sheet open (for example an ingredient's portion) leaves the recipe or meal editor instead of closing the sheet. The unsaved draft is kept and offered again.
  - A logged recipe serving can differ from the recipe's `per_serving` by a few hundredths of a kcal, because the serving is worked out from rounded per-100 values. The bound is in `docs/nutrition-api.md`.
  - An unsaved recipe draft keeps each ingredient's food as it was when the draft was kept. If that food then loses its serving size and is deleted, the restored row still says "2 servings" and the save is refused until the portion is changed to grams or the draft is discarded.
  - A deleted recipe ingredient whose stored amount cannot be sent back (the food changed from g to ml before it was deleted, or the amount is above 10000) asks for a new portion before the recipe can be saved again.
  - When the server refuses to renew a session while the app is open, the screens stay up with every request failing until the next reload.
  - Two rows with the same name still get identical button names in the Recipes and Meals lists and in the diary (`Edit` and `Delete` of the same food logged twice in one meal). The Saved, My foods and search lists number such rows.
