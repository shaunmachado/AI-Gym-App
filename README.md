# AI Gym App

An AI personal trainer: plan workout programs, log workouts in the gym, track progress, and get data-driven coaching from an AI that reads your actual training history.

**Status:** Phases 1 to 5 are complete: accounts and goals, the exercise library, the program builder, live workout tracking with history, and progress analytics with personal records and body weight. Retrieval-augmented generation (RAG, the knowledge half of Phase 8) is in: the AI Coach screen answers training questions from a curated, cited knowledge base. Calorie tracking is in too: scan a barcode (with the camera or from a picture), pick a portion and log it with its macros, enter foods by hand, and keep saved foods, recipes and saved meals. The AI Coach reads that food log. The rest of the AI coach (chat about your training data, recommendations, memory) is next. See [docs/development-checklist.md](docs/development-checklist.md) for what is next and [docs/architecture.md](docs/architecture.md) for the design.

| Part | Stack |
|---|---|
| Backend | Python 3.12+, FastAPI, SQLAlchemy 2, Alembic, Pydantic, PostgreSQL |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, React Router (mobile-first PWA) |
| Tests | Pytest (against real PostgreSQL), Vitest |

## Prerequisites (Windows 11)

- Python 3.12 or newer
- Node.js 20 or newer
- PostgreSQL: either Docker Desktop (recommended; uses the pgvector image needed later for RAG) or a local PostgreSQL install

All commands below are for PowerShell, run from the repository root unless stated.

## 1. Configure secrets

`.env` holds passwords and keys and is ignored by git. Create it from the template:

```powershell
Copy-Item .env.example .env
```

Then edit `.env`:

- Set `POSTGRES_PASSWORD` and put the same password into `DATABASE_URL` and `TEST_DATABASE_URL`.
- Optional: set `ANTHROPIC_API_KEY` to get written answers on the AI Coach screen, including answers about your food log. Without it, the coach still shows the most relevant knowledge-base notes.
- Set `JWT_SECRET_KEY` to the output of:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

## 2. Start PostgreSQL

**Option A, Docker (recommended).** Start Docker Desktop, then:

```powershell
docker compose up -d db
```

This starts PostgreSQL on port 5433 (so it does not clash with a local install on 5432) and creates both `ai_gym` and `ai_gym_test`. If something else already uses port 5433, change `POSTGRES_PORT` and the port in both URLs in `.env` (for example to 5434) and run the command again.

**Option B, an existing local PostgreSQL.** Create a user and the two databases (enter the `postgres` superuser password when asked, and use your own password in place of `your-password`):

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -c "CREATE ROLE gym LOGIN PASSWORD 'your-password';" -c "CREATE DATABASE ai_gym OWNER gym;" -c "CREATE DATABASE ai_gym_test OWNER gym;"
```

Then point `DATABASE_URL` and `TEST_DATABASE_URL` in `.env` at port 5432 with that password.

## 3. Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
alembic upgrade head
python -m app.seed
python -m app.ai.ingest
uvicorn app.main:app --reload
```

`python -m app.ai.ingest` loads `knowledge_base/*.md` into the database with embeddings. The first run downloads a small local embedding model (about 130 MB). Run it again after editing the notes; unchanged files are skipped.

- API: http://localhost:8000/api/v1
- Interactive API docs: http://localhost:8000/docs

To create a new migration after changing a model:

```powershell
alembic revision --autogenerate -m "describe the change"
```

## 4. Frontend

In a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open http://localhost:5173, create an account and pick your goals. The dev server forwards `/api` to the backend on port 8000.

## Food and calorie tracking

The **Food** tab is a food diary: four meal slots per day, a running total of calories, protein, carbs and fat, and optional daily targets.

**Adding a food.** Choose **Add food** in a meal slot, then one of:

- **Scan**: read a product barcode. The app looks the code up on [Open Food Facts](https://world.openfoodfacts.org), shows the product, and you enter how much you ate (grams, millilitres or servings) to get the calories and macros.
- **Search**: foods you logged before, your own foods, your recipes and products already looked up.
- **Create**: enter a food by hand from its label.
- **Meals**: log a saved meal, several foods in one go.

**Food library** (the **My foods** link on the Food tab):

- **Saved**: foods you starred. Tap the star next to any food to keep it here.
- **My foods**: the foods you entered by hand, to edit or delete.
- **Recipes**: a list of ingredients with a number of servings. The app adds the ingredients up and turns the recipe into one food, so you log "1 serving" instead of every ingredient. Weigh the finished dish and enter the cooked weight if you want exact values per gram.
- **Meals**: a group of foods you often eat together. Build one by hand, or choose **Save as meal** under a meal slot in the diary.

**Scanning without a camera.** In **Scan**, choose **Choose a picture** and pick a photo or screenshot of a barcode. On a computer you can also drop the picture onto the scanner, or copy it and paste it into the page. The picture is read on your device and is never uploaded. [docs/sample-barcodes](docs/sample-barcodes) has four pictures of real product barcodes to try. You can also type the digits under the barcode.

**Scanning with a phone's camera.** Browsers only open the camera on HTTPS or on `localhost`, so the phone needs the app over HTTPS:

1. Keep the backend running, and start a second frontend server: `npm run dev:phone` in `frontend`. It prints a `Network:` address such as `https://192.168.1.20:5174`.
2. Allow the port through Windows Firewall once, from PowerShell as administrator: `New-NetFirewallRule -DisplayName "AI Gym dev" -Direction Inbound -Protocol TCP -LocalPort 5174 -Action Allow -Profile Private`
3. With the phone on the same Wi-Fi, open that address. The certificate is self-signed, so the browser warns once: choose to continue. Log in, go to Food, Add food, Scan, and allow the camera.
4. Stop the server with Ctrl+C when you are done. It is a development server and should not stay open on the network.

On a phone, **Choose a picture** also offers taking a photo with the camera, so a single photo of the barcode works too.

**About the data.** Open Food Facts is a free, open database, so no API key is needed. It allows about 15 product lookups a minute; the app keeps each product it looked up for 30 days, so a product is only fetched once. Products there are entered by volunteers: some have no calories on file, and the app then offers to save your own corrected copy. Open Food Facts data is under the [Open Database License](https://opendatacommons.org/licenses/odbl/1.0/), and the app shows that credit on those foods. If you run this app for other people, set `OFF_USER_AGENT` in `.env` to identify it, as Open Food Facts asks.

## Tests

Backend (uses `TEST_DATABASE_URL`; the test database is wiped and rebuilt from the migrations on every run):

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
pytest
ruff check .
```

Frontend:

```powershell
cd frontend
npm test
npm run lint
npm run build
```

## PyCharm Professional

1. Open the repository root as the project.
2. **Settings > Project > Python Interpreter > Add Interpreter > Existing**, and pick `backend\.venv\Scripts\python.exe`.
3. Right-click the `backend` folder and choose **Mark Directory as > Sources Root**.
4. Add a **FastAPI** run configuration: application file `backend\app\main.py`, working directory `backend`, Uvicorn options `--reload`.
5. Add a **pytest** run configuration with working directory `backend` and target `tests`.
6. For the frontend, open `frontend\package.json` and run the `dev` script from the gutter, or add an npm run configuration.

## API

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/health` | Liveness and database check |
| POST | `/api/v1/auth/register` | Create an account |
| POST | `/api/v1/auth/login` | Get an access token (refresh token is set as an HttpOnly cookie) |
| POST | `/api/v1/auth/refresh` | Rotate the refresh token and get a new access token |
| POST | `/api/v1/auth/logout` | Revoke the refresh token |
| GET, PATCH | `/api/v1/users/me` | Read or update account and profile |
| GET, PATCH | `/api/v1/users/me/preferences` | Read or update training preferences |
| GET, PUT | `/api/v1/users/me/goals` | Read or replace current fitness goals (history is kept) |
| GET, POST, PATCH | `/api/v1/exercises`, `/api/v1/exercises/{id}` | Search the library, custom exercises |
| GET, PUT | `/api/v1/exercises/{id}/preference` | Per-exercise targets and progression settings |
| GET, POST, PATCH, DELETE | `/api/v1/programs`, `/api/v1/templates` | Programs, versions and training days |
| GET | `/api/v1/programs/active/next-workout` | Today's or the next workout |
| GET, POST, PATCH, DELETE | `/api/v1/workouts`, `/api/v1/workout-exercises`, `/api/v1/sets` | Live tracking and history |
| GET | `/api/v1/exercises/{id}/history`, `/api/v1/workouts/export` | Exercise history, CSV/JSON export |
| GET | `/api/v1/analytics/*` | Dashboard, strength, volume, muscle groups, records, body weight |
| GET, POST, PATCH, DELETE | `/api/v1/body-measurements` | Body weight and measurements |
| GET | `/api/v1/ai/knowledge/search?q=` | Knowledge-base passages closest to a question |
| POST | `/api/v1/ai/knowledge/ask` | Answer a question from the knowledge base, citing the passages used |
| GET | `/api/v1/ai/knowledge/documents` | Knowledge-base sources and their citations |
| GET | `/api/v1/nutrition/foods/barcode/{barcode}` | Look a product up by barcode (Open Food Facts, cached) |
| GET, POST, PATCH, DELETE | `/api/v1/nutrition/foods`, `/api/v1/nutrition/foods/{id}` | Search foods; hand-entered foods |
| PUT, DELETE | `/api/v1/nutrition/foods/{id}/saved` | Star or unstar a food |
| GET, POST, PATCH, DELETE | `/api/v1/nutrition/log`, `/api/v1/nutrition/log/{id}` | The food diary for a day |
| GET | `/api/v1/nutrition/summary` | Daily totals over the last days |
| GET, PUT | `/api/v1/nutrition/targets` | Daily calorie and macro targets |
| GET, POST, PUT, DELETE | `/api/v1/nutrition/recipes`, `/api/v1/nutrition/recipes/{id}` | Recipes |
| GET, POST, PUT, DELETE | `/api/v1/nutrition/saved-meals`, `/api/v1/nutrition/saved-meals/{id}` | Saved meals |
| POST | `/api/v1/nutrition/saved-meals/from-log`, `/api/v1/nutrition/saved-meals/{id}/log` | Save a diary meal slot as a meal; log a saved meal |

The nutrition endpoints, with the portion and recipe maths, are described in [docs/nutrition-api.md](docs/nutrition-api.md).

The full list with request and response shapes is at http://localhost:8000/docs.

## Security notes

- Never commit `.env`. Only `.env.example`, with placeholder values, is in git.
- Passwords are hashed with Argon2id. Refresh tokens are stored only as hashes and rotate on every use.
- Set `REFRESH_COOKIE_SECURE=true` whenever the app is served over HTTPS.
