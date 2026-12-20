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
- Profile endpoints take metric values (`height_cm`, `*_weight_kg`); the frontend converts from the user's display units when the profile screen is built.
