# Cross-feature contracts (Phases 2 to 5)

All four areas are built and merged. The interactive API docs at http://localhost:8000/docs list every endpoint with its request and response shapes.

Phases 2 to 5 are built in parallel. These are the agreements between features so each can be built and tested on its own. Base path for every endpoint: `/api/v1`. Every endpoint requires a logged-in user, and every query must be limited to that user's data (return 404, not 403, for another user's object).

Calorie tracking came later and has its own contract: [nutrition-api.md](nutrition-api.md) covers the food, diary, target, recipe and saved-meal endpoints under `/api/v1/nutrition`, with the portion and recipe maths. Its files are `routers/nutrition.py`, `routers/nutrition_library.py`, the matching services, repositories and schemas, `services/open_food_facts.py`, and on the frontend `pages/nutrition/`, `components/nutrition/`, `services/nutrition.ts` and `types/nutrition.ts`.

## Ownership

| Area | Backend files | Frontend files |
|---|---|---|
| Exercise library (Phase 2) | `routers/exercises.py`, `services/exercise_service.py`, `repositories/exercise_repository.py`, `schemas/exercise.py` | `pages/exercises/`, `services/exercises.ts`, `types/exercise.ts` |
| Program builder (Phase 3) | `routers/programs.py`, `routers/templates.py`, `services/program_service.py`, `repositories/program_repository.py`, `schemas/program.py` | `pages/programs/`, `services/programs.ts`, `types/program.ts` |
| Workout tracking (Phase 4) | `routers/workouts.py`, `services/workout_service.py`, `repositories/workout_repository.py`, `schemas/workout.py` | `pages/workout/`, `services/workouts.ts`, `types/workout.ts` |
| Analytics (Phase 5) | `analytics/` package, `routers/analytics.py`, `routers/body.py`, `schemas/analytics.py`, `schemas/body.py` | `pages/progress/`, `services/analytics.ts`, `types/analytics.ts` |

Shared and already on main: `services/exercise_service.get_visible_exercise()` (use it to validate any exercise id from a request), `schemas/common.Page`, `utils/units.py`, `components/ExercisePicker.tsx`, `components/ui.tsx` (`Card`, `Button`, `SecondaryButton`, `TextField`, `ErrorText`, `Sheet`), `utils/units.ts`, test fixtures `auth_headers`, `headers_for(client, email)` and `library` (seeded exercises, slug to id).

## Exercises (Phase 2, list and detail already built)

- `GET /exercises?q&muscle&muscle_role&category&movement_pattern&mechanics&equipment&custom_only&include_archived&limit&offset` returns `Page[ExerciseSummary]`.
- `GET /exercises/{id}` returns `ExerciseRead` (summary plus slug, difficulty, equipment, instructions, muscles, alternatives).
- `GET /muscle-groups`.
- `GET /exercises/{id}/history` belongs to Workout tracking. `GET /exercises/{id}/analytics` belongs to Analytics. Both live in their own router files, not in `routers/exercises.py`.

## Templates (provided by Program builder, used by Workout tracking)

`GET /templates` returns the user's templates in the **active program's current version** plus standalone templates (`program_id` null). Query `?program_id=` limits to one program's current version.

```json
[
  {
    "id": 7,
    "name": "Push A",
    "program_id": 3,
    "program_name": "Hypertrophy PPL",
    "program_version_id": 5,
    "day_of_week": 1,
    "position": 0,
    "notes": null,
    "exercises": [
      {
        "id": 21,
        "exercise_id": 1,
        "exercise_name": "Barbell Bench Press",
        "position": 0,
        "target_sets": 2,
        "rep_min": 5,
        "rep_max": 8,
        "rest_seconds": 180,
        "superset_group": null,
        "notes": null
      }
    ]
  }
]
```

`GET /templates/{id}` returns one template in the same shape.

`GET /programs/active/next-workout` returns `{"template": <template as above> | null, "reason": "scheduled_today" | "next_in_rotation" | "rest_day" | "no_active_program"}`. For weekly programs it uses today's ISO weekday; for rotating programs it picks the template after the one used in the user's most recent completed session from that program.

Editing a template (or a program) that has been used by a workout session must not change that session. Sessions already copy the targets, so templates can be edited in place; program versions are added when the program structure changes (see the Program builder brief).

## Workout sessions (provided by Workout tracking, read by Analytics)

Analytics reads the database directly with these rules:

- Only sessions with `status = 'completed'` count.
- A set counts toward volume and records only if `is_completed` is true and `set_type` is not `warmup`.
- Weights are stored as entered with `weight_unit`; convert with `app/utils/units.py` before combining sets in different units. Analytics reports in the user's `profile.weight_unit`.
- A session's date is `started_at`.

`POST /workouts/{id}/finish` sets `status = 'completed'`, `ended_at`, and `duration_seconds = ended_at - started_at - paused_seconds`.

## Personal records (provided by Analytics)

`app/analytics/records.py` exposes `update_personal_records(db, session: WorkoutSession) -> list[PersonalRecord]`: it compares the session's sets with earlier history and stores new records. `POST /workouts/{id}/finish` calls it and returns the new records as `new_personal_records`. Editing or deleting a completed workout calls `rebuild_personal_records(db, user_id)`.
