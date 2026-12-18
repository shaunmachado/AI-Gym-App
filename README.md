# AI Gym App

An AI personal trainer: plan workout programs, log workouts in the gym, track progress, and get data-driven coaching from an AI that reads your actual training history.

**Status:** Phase 1 (project foundation) is complete: database schema, migrations, authentication, user profile and goals, an exercise library seed, and the mobile-first app shell. See [docs/development-checklist.md](docs/development-checklist.md) for what is next and [docs/architecture.md](docs/architecture.md) for the design.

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
uvicorn app.main:app --reload
```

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

## API (Phase 1)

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

## Security notes

- Never commit `.env`. Only `.env.example`, with placeholder values, is in git.
- Passwords are hashed with Argon2id. Refresh tokens are stored only as hashes and rotate on every use.
- Set `REFRESH_COOKIE_SECURE=true` whenever the app is served over HTTPS.
