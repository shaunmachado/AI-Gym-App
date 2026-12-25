# Architecture

This document covers the Phase 1 foundation: the system overview, the database design, the folder structure and the decisions made so far. It is updated as later phases land.

## System overview

```mermaid
flowchart TD
    A["React + TypeScript PWA<br/>(Vite, Tailwind)"] -->|"/api/v1 (JSON, JWT)"| B["FastAPI backend"]
    B --> R["Routers<br/>(HTTP only)"]
    R --> S["Services<br/>(business rules)"]
    S --> P["Repositories<br/>(queries)"]
    P --> DB[("PostgreSQL")]
    S --> AN["Analytics engine<br/>(Phase 5)"]
    S --> AI["AI orchestrator<br/>(Phases 6-8)"]
    AI --> T["Structured data tools"] --> S
    AI --> RAG["RAG retrieval<br/>(pgvector)"] --> DB
    AI --> LLM["Claude API"]
    LLM --> V["Recommendation validator"] --> S
```

**Layers in the backend**

| Layer | Folder | Responsibility |
|---|---|---|
| Routers | `backend/app/routers/` | HTTP: parse requests, call a service, shape the response. No business logic. |
| Schemas | `backend/app/schemas/` | Pydantic request and response models with validation. |
| Services | `backend/app/services/` | Business rules (registration, token rotation, goal history). Raise domain errors from `app/utils/errors.py`, never HTTP exceptions, so AI tools and background jobs can reuse them. |
| Repositories | `backend/app/repositories/` | SQLAlchemy queries. No rules. |
| Models | `backend/app/models/` | SQLAlchemy 2.0 ORM models, one module per area. |
| Auth | `backend/app/auth/` | Password hashing, JWTs, the `CurrentUser` dependency. |

User identity always comes from the verified access token (`CurrentUser`), never from a request parameter. Every later endpoint and every AI tool must filter by that user id.

## Authentication

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as API
    B->>A: POST /auth/login {email, password}
    A-->>B: {access_token} + Set-Cookie refresh_token (HttpOnly, path=/api/v1/auth)
    B->>A: GET /users/me  (Authorization: Bearer access_token)
    Note over B,A: access token expires after 15 min
    B->>A: POST /auth/refresh (cookie sent automatically)
    A-->>B: new access_token + new refresh cookie (old one revoked)
```

* Passwords are hashed with Argon2id (`pwdlib`). Login takes the same time whether or not the email exists, so accounts cannot be discovered by timing.
* Access tokens are short-lived HS256 JWTs kept only in memory in the browser.
* Refresh tokens are random opaque strings in an HttpOnly, SameSite=Strict cookie that is only sent to `/api/v1/auth`. The database stores only their SHA-256 hash.
* Each refresh rotates the token. If an already-used refresh token is presented again, the whole token family is revoked (stolen-token detection) and the user must log in again.
* In development the Vite dev server proxies `/api` to the backend, so the browser sees one origin and the cookie works without cross-site settings.

## Database

24 tables from the spec, plus `refresh_tokens` (auth), `exercise_alternatives` (links between substitutable exercises) and eight nutrition tables (see [Nutrition](#nutrition-calorie-tracking)). Every table has timezone-aware `created_at` (and `updated_at` where rows change).

### Core workout relationships

```mermaid
erDiagram
    USERS ||--|| USER_PROFILES : has
    USERS ||--|| USER_PREFERENCES : has
    USERS ||--o{ USER_GOALS : "sets (history kept)"
    USERS ||--o{ REFRESH_TOKENS : "logs in with"
    USERS ||--o{ EXERCISES : "creates custom"
    EXERCISES ||--o{ EXERCISE_MUSCLES : trains
    MUSCLE_GROUPS ||--o{ EXERCISE_MUSCLES : "trained by"
    EXERCISES }o--o{ EXERCISES : "alternative to"
    USERS ||--o{ EXERCISE_PREFERENCES : configures
    EXERCISES ||--o{ EXERCISE_PREFERENCES : "configured in"
    USERS ||--o{ WORKOUT_PROGRAMS : creates
    WORKOUT_PROGRAMS ||--o{ PROGRAM_VERSIONS : "versioned as"
    PROGRAM_VERSIONS ||--o{ WORKOUT_TEMPLATES : defines
    WORKOUT_TEMPLATES ||--o{ TEMPLATE_EXERCISES : includes
    EXERCISES ||--o{ TEMPLATE_EXERCISES : references
    USERS ||--o{ WORKOUT_SESSIONS : performs
    WORKOUT_TEMPLATES o|--o{ WORKOUT_SESSIONS : "started from"
    WORKOUT_SESSIONS ||--o{ WORKOUT_EXERCISES : contains
    EXERCISES ||--o{ WORKOUT_EXERCISES : references
    WORKOUT_EXERCISES ||--o{ WORKOUT_SETS : contains
    WORKOUT_SETS ||--o{ PERSONAL_RECORDS : achieves
    USERS ||--o{ BODY_MEASUREMENTS : logs
    USERS ||--o{ RECOVERY_LOGS : logs
```

### AI tables

```mermaid
erDiagram
    USERS ||--o{ AI_RECOMMENDATIONS : receives
    EXERCISES o|--o{ AI_RECOMMENDATIONS : about
    WORKOUT_SESSIONS o|--o{ AI_RECOMMENDATIONS : "follows"
    USERS ||--o{ AI_CONVERSATIONS : has
    AI_CONVERSATIONS ||--o{ AI_MESSAGES : contains
    USERS ||--o{ AI_MEMORIES : "remembered as"
    KNOWLEDGE_DOCUMENTS ||--o{ KNOWLEDGE_CHUNKS : "split into"
```

### Nutrition tables

```mermaid
erDiagram
    USERS o|--o{ FOODS : "owns (custom, recipe)"
    USERS ||--o{ FOOD_LOG_ENTRIES : logs
    FOODS o|--o{ FOOD_LOG_ENTRIES : "snapshot of"
    USERS ||--o| NUTRITION_TARGETS : sets
    USERS ||--o{ SAVED_FOODS : stars
    FOODS ||--o{ SAVED_FOODS : "starred as"
    USERS ||--o{ RECIPES : writes
    RECIPES ||--|| FOODS : "is logged as"
    RECIPES ||--o{ RECIPE_INGREDIENTS : "made of (snapshots)"
    FOODS o|--o{ RECIPE_INGREDIENTS : "taken from"
    USERS ||--o{ SAVED_MEALS : keeps
    SAVED_MEALS ||--o{ SAVED_MEAL_ITEMS : lists
    FOODS ||--o{ SAVED_MEAL_ITEMS : "refers to"
```

### Design decisions

| Decision | Why |
|---|---|
| Sessions snapshot the template (name, target sets, rep range, rest) when they start. Templates are referenced with `ON DELETE SET NULL`. | Editing or deleting a template must never change a completed workout. |
| Set weights are stored exactly as entered, with their unit (`weight` + `weight_unit`). Profile body values are stored in metric (`height_cm`, `current_weight_kg`) with the display units saved separately. | A 185 lb set stays 185 lb instead of 83.91 kg and back. Conversions happen in analytics, with documented precision. |
| `position` columns order exercises in templates and sessions and sets in exercises. | Order is independent of ids, so drag-and-drop reordering is a cheap update, and the same exercise can appear twice in one workout. |
| Enums are stored as VARCHAR with the values validated in Python, not as PostgreSQL ENUM types. | Adding a value (a new set type, a new goal) is a code change, not a migration that alters a type. |
| Program structure lives in `program_versions`. The current version is the highest `version_number`. | History of programs is preserved, and sessions point to the exact version they followed. |
| At most one active program per user (partial unique index). Global exercise slugs are unique; custom exercises are unique per owner. | Integrity enforced by the database, not only by code. |
| Goals are never deleted when changed: dropped goals get `ended_at`. | The AI and analytics can see how goals changed over time. |
| `workout_sessions.client_id` (UUID) is unique per user. | An offline client can retry a submission without creating a duplicate workout. |
| CHECK constraints for RIR (0-10), RPE (1-10), non-negative weights and reps, a unit whenever a weight is set, recovery ratings 1-5. | Bad data is rejected even if a bug slips past API validation. |
| `knowledge_chunks.embedding` is a `vector(384)` column with an HNSW cosine index; the migration enables the pgvector extension. | Semantic search runs inside PostgreSQL next to the rest of the data, as the spec asks. |
| Deleting a user cascades to all their data. Exercises used in templates or workouts cannot be deleted (a deferred `NO ACTION` check); they are archived instead. | Supports account deletion while protecting history. |

### Knowledge retrieval (RAG)

- **Sources.** `knowledge_base/*.md`: one document per file, YAML front matter for title, topics, evidence type (`research` or `practice`) and citations. Each `## ` section is one chunk.
- **Ingestion.** `python -m app.ai.ingest` (`app/ai/ingest.py`) embeds each chunk together with its title, heading and topics, and stores it in `knowledge_chunks`. A SHA-256 of the file and the embedding model name makes re-runs skip unchanged files; edited files are re-embedded and deleted files removed.
- **Embeddings.** `BAAI/bge-small-en-v1.5` (384 dimensions) runs locally through fastembed (`app/ai/embeddings.py`), so search needs no API key. The model is behind a small `Embedder` protocol; tests use a deterministic fake.
- **Search.** `app/ai/retrieval.py` orders chunks by pgvector cosine distance. Matches below `RAG_MIN_SCORE` (default 0.55) are dropped: on-topic questions score about 0.6 to 0.9, unrelated ones about 0.4.
- **Answers.** `app/services/knowledge_service.py` sends the top 5 passages, numbered, to Claude (`app/ai/providers.py`, model `ANTHROPIC_MODEL`, low effort, server-side refusal fallback). The prompt (`app/ai/prompts.py`) requires `[n]` citations, says when the notes don't cover a question, labels research versus practice, and forbids invented user data and diagnoses. The response marks which passages were cited. Without an API key, or if the call fails, the passages are returned with a notice instead.
- **Not yet.** The coach does not see the user's own training data here; that arrives with Phase 6 tool calling, which will reuse this retrieval.

### Nutrition (calorie tracking)

The contract, with the exact portion and recipe maths, is [nutrition-api.md](nutrition-api.md). The shape of it:

- **Foods.** One `foods` table holds three kinds, told apart by `source`: products from Open Food Facts (shared by all users, no owner, found by barcode), foods a user entered by hand (`custom`) and recipes (`recipe`). Nutrients are stored per 100 g, or per 100 ml for drinks (`basis`), with an optional serving size. A CHECK constraint keeps shared products ownerless and everything else owned.
- **Barcode lookup.** `app/services/open_food_facts.py` reads one product from the Open Food Facts v3 API, converts its fields (kJ to kcal, salt to sodium, serving units) and rejects values no label can have. The product is cached in `foods` for 30 days, because the API allows about 15 product reads a minute. A user's own food with the same barcode wins over the shared product. When Open Food Facts is down, the lookup answers 503 and the app offers manual entry.
- **The diary.** A `food_log_entries` row copies the food's name, basis, serving size and per-100 values at the moment of logging, and stores the totals for the portion. Editing or deleting a food never changes what was eaten in the past, and editing an entry's portion recalculates from the entry's own copy. All amounts are `Decimal`, rounded half up to 2 places at defined points, so totals do not drift.
- **Dates.** The server never uses its own clock for "today": the app sends the calendar date on the user's device (`eaten_on`).
- **Saved foods.** A star is a row in `saved_foods` (user, food).
- **Recipes.** A recipe owns a list of ingredient snapshots and one `foods` row with `source = 'recipe'`: per-100 values are the ingredient totals divided by the total weight (the cooked weight when given), and the serving size is the total weight divided by the servings. Because a recipe is a food, it is searched, starred and logged through the same code as any other food, and can be an ingredient of another recipe (but not of itself). Deleting a recipe archives its food, so the diary keeps its history.
- **Saved meals.** A saved meal is a list of references to foods with portions, not snapshots: it always uses the foods' current values. Logging it creates one normal diary entry per item in one transaction; items whose food is gone or no longer fits are skipped and reported.
- **Scanning.** `frontend/src/components/nutrition/BarcodeScanner.tsx` uses the browser's `BarcodeDetector` where it exists (Chrome on Android) and otherwise a WebAssembly build of ZXing bundled with the app (`detector.ts`), for EAN-13, EAN-8, UPC-A and UPC-E. It reads from the camera, or from a picture that was chosen, pasted or dropped (`pictureScan.ts`, which retries at other sizes and turned 45 degrees). Decoding happens on the device; only the digits go to the server. The camera needs HTTPS or `localhost`, which is what `npm run dev:phone` is for; pictures work anywhere.
- **AI Coach.** `app/ai/user_context.py` builds a short, computed summary of the user's food log (today, the last 7 days, targets, most-logged foods) that goes with each coach question inside a `<user_data>` block. The numbers are added up in code, food names are cleaned so they cannot break out of the block, and the prompt tells the model to treat the block as data.

### Muscle group volume (analytics, Phase 5)

`exercise_muscles.role` marks each muscle of an exercise as `primary` (direct) or `secondary` (indirect). `app/analytics/muscles.py` counts volume per muscle group like this:

* Only completed, non-warm-up sets from completed sessions count (the same rules as all analytics).
* Each counted set gives **1 direct set** to every primary muscle of its exercise and **1 indirect set** to every secondary muscle. Bench press (chest primary; front delts and triceps secondary) for 3 sets = chest 3 direct, front delts 3 indirect, triceps 3 indirect.
* **Weighted sets = direct + 0.5 x indirect.** Direct and indirect counts are always reported separately as well as the weighted total, so the 0.5 factor is visible and can be revisited.
* Weekly averages divide the totals by the window length in weeks (days / 7; for "all time" the window starts at the first workout; never less than 1 week). The weekly series uses ISO weeks (Monday start, UTC dates from `started_at`).
* Distribution % is each muscle's share of all weighted sets in the period. "Last trained" looks at all history, direct or indirect.
* The cardiovascular "muscle group" is left out of muscle analytics.
* Balance checks: push vs pull compares counted sets of push movement patterns (horizontal/vertical push) with pull patterns (horizontal/vertical pull), healthy ratio 0.67 to 1.5; quads vs hamstrings and biceps vs triceps compare weighted sets, healthy ratio 0.5 to 2. Fewer than 6 sets in total is reported as "not enough data" rather than flagged. Each check returns a plain-language explanation.

Other analytics rules: estimated 1RM uses Epley, `W x (1 + R / 30)`, labelled as an estimate, only for `weight_reps` exercises and sets of 1 to 12 reps. Volume is weight x reps for `weight_reps` and `weighted_bodyweight` exercises. Body weight uses a trailing 7-day time window for its rolling average.

## Folder structure

```text
AI-Gym-App/
├── backend/
│   ├── app/
│   │   ├── main.py              FastAPI app factory, CORS, error handlers
│   │   ├── config.py            Settings from environment / .env
│   │   ├── database.py          Engine, session, get_db dependency
│   │   ├── auth/                Hashing, JWT, CurrentUser dependency
│   │   ├── models/              SQLAlchemy models (user, exercise, program, workout, body, ai, nutrition)
│   │   ├── schemas/             Pydantic request/response models
│   │   ├── routers/             One module per area (auth, users, exercises, programs, workouts, analytics, ai, nutrition, ...)
│   │   ├── services/            Business rules per area, plus open_food_facts (barcode lookups)
│   │   ├── repositories/        Queries per area
│   │   ├── ai/                  Embeddings, ingestion, retrieval, prompts, the user's food-log summary
│   │   ├── analytics/           Volume, records, muscle groups, body weight
│   │   ├── seed/                Exercise library seed data (python -m app.seed)
│   │   └── utils/               Domain errors
│   ├── migrations/              Alembic environment and versions
│   ├── tests/                   Pytest suite (real PostgreSQL)
│   ├── alembic.ini
│   ├── pyproject.toml           Pytest and Ruff settings
│   ├── requirements.txt         Runtime dependencies
│   ├── requirements-dev.txt     Test and lint dependencies
│   └── Dockerfile
├── frontend/
│   ├── public/                  PWA manifest and icon
│   └── src/
│       ├── components/          Shared UI (Card, Button, TextField, ProtectedRoute); nutrition/ holds the scanner, portion picker and food library parts
│       ├── layouts/             AppLayout with the bottom tab bar
│       ├── pages/               Login, Register, Home, Workout, Programs, Progress, Food (nutrition/), AI Coach
│       ├── services/            API client (token handling, refresh)
│       ├── stores/              Auth context
│       ├── types/               API types
│       └── test/                Vitest setup
├── docker/                      Database init script
├── docs/                        Architecture, API contracts, development checklist, sample barcode pictures
├── knowledge_base/              Curated, cited RAG sources (one Markdown file per document)
├── docker-compose.yml
├── .env.example
└── README.md
```

Folders from the spec that have no code yet (`frontend/src/hooks`) are created in the phase that needs them.

## Dependencies

**Backend**

| Package | Purpose |
|---|---|
| fastapi, uvicorn | Web framework and ASGI server; automatic OpenAPI docs at `/docs`. |
| sqlalchemy | ORM (2.0-style typed models). |
| alembic | Database migrations. |
| psycopg[binary] | PostgreSQL driver (psycopg 3). Binary wheels avoid needing a C compiler on Windows. |
| pydantic[email], pydantic-settings | Validation, email validation and settings from environment variables. |
| pyjwt | Signing and verifying access tokens. |
| pwdlib[argon2] | Argon2id password hashing. |
| anthropic, fastembed, pgvector, pyyaml | Claude API, local embeddings, the vector column type and knowledge-base front matter. |
| httpx2 | HTTP client for Open Food Facts barcode lookups, and the FastAPI test client transport. |
| pytest, ruff (dev) | Tests and linting/formatting. |

**Frontend**

| Package | Purpose |
|---|---|
| react, react-dom, typescript, vite | App framework, types and dev server/build. |
| react-router | Client-side routing. |
| tailwindcss, @tailwindcss/vite | Styling with design tokens (dark charcoal and green accent). |
| lucide-react | Consistent icon set. |
| recharts | Charts on the Progress screens. |
| barcode-detector, zxing-wasm | Barcode reading in browsers without a built-in `BarcodeDetector`; the WebAssembly file is bundled, not fetched from a CDN. |
| @vitejs/plugin-basic-ssl (dev) | Self-signed HTTPS for `npm run dev:phone`, so a phone on the home network can use its camera. |
| vitest, jsdom, @testing-library/* (dev) | Component and unit tests. |

shadcn/ui is not used; components are hand-rolled with Tailwind. There is no service worker yet; the workout tracker keeps its own local copy and offline queue.
