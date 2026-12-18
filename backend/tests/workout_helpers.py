"""Helpers shared by the workout tests (templates are built with the ORM directly)."""

from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import ProgramVersion, TemplateExercise, WorkoutProgram, WorkoutTemplate

API = "/api/v1"


def user_id(client: TestClient, headers: dict[str, str]) -> int:
    return client.get(f"{API}/users/me", headers=headers).json()["id"]


def make_template(
    db: Session, owner_id: int, exercises: list[tuple[int, int, int, int, int]], name: str = "Push A"
) -> WorkoutTemplate:
    """Create a program version with one template. exercises: (exercise_id, sets, rep_min, rep_max, rest)."""
    program = WorkoutProgram(user_id=owner_id, name="PPL", is_active=False)
    version = ProgramVersion(version_number=1)
    program.versions.append(version)
    template = WorkoutTemplate(user_id=owner_id, name=name, position=0)
    version.templates.append(template)
    for position, (exercise_id, sets, rep_min, rep_max, rest) in enumerate(exercises):
        template.exercises.append(
            TemplateExercise(
                exercise_id=exercise_id,
                position=position,
                target_sets=sets,
                rep_min=rep_min,
                rep_max=rep_max,
                rest_seconds=rest,
            )
        )
    db.add(program)
    db.flush()
    return template


def iso(days_ago: float = 0, minutes: float = 0) -> str:
    return (datetime.now(UTC) - timedelta(days=days_ago, minutes=minutes)).isoformat()


def start(client: TestClient, headers: dict[str, str], **body) -> dict:
    response = client.post(f"{API}/workouts", headers=headers, json=body)
    assert response.status_code in (200, 201), response.text
    return response.json()


def log_sets(client: TestClient, headers: dict[str, str], workout_exercise: dict, values: list[tuple]) -> None:
    """Fill and complete sets: values are (weight, reps) or (weight, reps, set_type)."""
    sets = workout_exercise["sets"]
    for index, value in enumerate(values):
        weight, reps, *rest = value
        body = {"weight": weight, "reps": reps, "is_completed": True}
        if rest:
            body["set_type"] = rest[0]
        if index < len(sets):
            r = client.patch(f"{API}/sets/{sets[index]['id']}", headers=headers, json=body)
        else:
            r = client.post(f"{API}/workout-exercises/{workout_exercise['id']}/sets", headers=headers, json=body)
        assert r.status_code in (200, 201), r.text


def finish(client: TestClient, headers: dict[str, str], workout_id: int, **body) -> dict:
    response = client.post(f"{API}/workouts/{workout_id}/finish", headers=headers, json=body)
    assert response.status_code == 200, response.text
    return response.json()


def completed_workout(
    client: TestClient,
    headers: dict[str, str],
    days_ago: float,
    exercises: list[tuple[int, list[tuple]]],
    name: str = "Workout",
) -> dict:
    """Log a whole past workout: exercises are (exercise_id, [(weight, reps), ...])."""
    workout = start(client, headers, name=name, started_at=iso(days_ago))
    for exercise_id, values in exercises:
        we = client.post(
            f"{API}/workouts/{workout['id']}/exercises",
            headers=headers,
            json={"exercise_id": exercise_id, "target_sets": max(1, len(values))},
        ).json()
        log_sets(client, headers, we, values)
    return finish(client, headers, workout["id"], ended_at=iso(days_ago, minutes=-60))
