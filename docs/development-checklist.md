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

## Phase 2: Exercise management (next)

- [ ] `GET /exercises` with search and filters (muscle group, equipment, movement pattern, type), pagination
- [ ] `POST/PATCH /exercises` for custom exercises (owner only), archive instead of delete
- [ ] `GET /exercises/{id}` with muscles and alternatives
- [ ] Exercise library screen with search and filters
- [ ] Add shadcn/ui when the first complex components are built

## Later phases

- [ ] Phase 3: programs, versions, templates, exercise preferences, drag-and-drop ordering
- [ ] Phase 4: live workout tracking, previous performance, rest timer, offline sync, history
- [ ] Phase 5: analytics (volume, Epley 1RM, PRs, muscle volume), Recharts dashboard
- [ ] Phase 6: Claude API integration, tool calling, chat
- [ ] Phase 7: progression recommendations with validation, post-workout analysis
- [ ] Phase 8: pgvector RAG, AI memory
- [ ] Phase 9: recovery tracking, weekly reports, natural-language logging
- [ ] Phase 10: rate limiting, production Docker images, deployment

## Known follow-ups

- Rate limiting on login and register (Section 11) is not in place yet; planned with Phase 10 hardening, or earlier if the API is exposed publicly.
- Profile endpoints take metric values (`height_cm`, `*_weight_kg`); the frontend converts from the user's display units when the profile screen is built.
