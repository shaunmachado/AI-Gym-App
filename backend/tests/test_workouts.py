"""Workout sessions: starting, snapshots, idempotency, the one-active rule, pause/resume, finish."""

import uuid
from datetime import UTC, datetime, timedelta

from app.models import WorkoutSession
from tests.conftest import headers_for
from tests.workout_helpers import API, finish, iso, log_sets, make_template, start, user_id

URL = f"{API}/workouts"


def test_requires_auth(client):
    assert client.get(URL).status_code == 401
    assert client.post(URL, json={}).status_code == 401


def test_start_empty_workout(client, auth_headers):
    response = client.post(URL, headers=auth_headers, json={"name": "Arms"})
    assert response.status_code == 201
    body = response.json()
    assert body["name"] == "Arms" and body["status"] == "in_progress"
    assert body["exercises"] == [] and body["template_id"] is None
    assert body["paused_seconds"] == 0 and body["ended_at"] is None and body["paused_at"] is None
    assert body["default_rest_seconds"] > 0

    unnamed = client.post(f"{URL}/{body['id']}/finish", headers=auth_headers)
    assert unnamed.status_code == 200
    assert start(client, auth_headers)["name"] == "Workout"


def test_start_from_template_snapshots_targets_and_precreates_sets(client, db, auth_headers, library):
    owner = user_id(client, auth_headers)
    template = make_template(
        db, owner, [(library["barbell-bench-press"], 2, 5, 8, 180), (library["cable-fly"], 3, 10, 15, 90)]
    )
    workout = start(client, auth_headers, template_id=template.id)

    assert workout["name"] == "Push A"
    assert workout["template_id"] == template.id
    assert workout["program_version_id"] == template.program_version_id
    bench, fly = workout["exercises"]
    assert (
        bench["exercise_name"],
        bench["target_sets"],
        bench["rep_min"],
        bench["rep_max"],
        bench["rest_seconds"],
    ) == (
        "Barbell Bench Press",
        2,
        5,
        8,
        180,
    )
    assert bench["template_exercise_id"] == template.exercises[0].id
    assert len(bench["sets"]) == 2 and len(fly["sets"]) == 3
    assert all(s["set_type"] == "working" and not s["is_completed"] and s["weight"] is None for s in bench["sets"])
    assert [s["position"] for s in fly["sets"]] == [0, 1, 2]
    assert all(s["weight_unit"] == "lb" for s in bench["sets"])  # profile default unit


def test_template_edits_do_not_change_the_session(client, db, auth_headers, library):
    owner = user_id(client, auth_headers)
    template = make_template(db, owner, [(library["barbell-bench-press"], 2, 5, 8, 180)])
    workout = start(client, auth_headers, template_id=template.id)
    log_sets(client, auth_headers, workout["exercises"][0], [(185, 8), (185, 7)])
    finish(client, auth_headers, workout["id"])

    template.name = "Push A (heavy)"
    template.exercises[0].target_sets, template.exercises[0].rep_min, template.exercises[0].rep_max = 4, 3, 5
    db.flush()

    stored = client.get(f"{URL}/{workout['id']}", headers=auth_headers).json()
    assert stored["name"] == "Push A"
    bench = stored["exercises"][0]
    assert (bench["target_sets"], bench["rep_min"], bench["rep_max"]) == (2, 5, 8)
    assert [(s["weight"], s["reps"]) for s in bench["sets"]] == [("185.00", 8), ("185.00", 7)]

    db.delete(template)
    db.flush()
    db.expire_all()
    after_delete = client.get(f"{URL}/{workout['id']}", headers=auth_headers).json()
    assert after_delete["template_id"] is None and after_delete["exercises"][0]["rep_max"] == 8


def test_cannot_start_from_another_users_template(client, db, library):
    owner = headers_for(client, "owner@example.com")
    other = headers_for(client, "other@example.com")
    template = make_template(db, user_id(client, owner), [(library["barbell-bench-press"], 2, 5, 8, 180)])
    assert client.post(URL, headers=other, json={"template_id": template.id}).status_code == 404
    assert client.post(URL, headers=owner, json={"template_id": 999999}).status_code == 404


def test_client_id_makes_start_idempotent(client, db, auth_headers, library):
    owner = user_id(client, auth_headers)
    template = make_template(db, owner, [(library["barbell-bench-press"], 2, 5, 8, 180)])
    client_id = str(uuid.uuid4())
    first = client.post(URL, headers=auth_headers, json={"template_id": template.id, "client_id": client_id})
    retry = client.post(URL, headers=auth_headers, json={"template_id": template.id, "client_id": client_id})
    assert first.status_code == 201 and retry.status_code == 200
    assert first.json()["id"] == retry.json()["id"] and retry.json()["client_id"] == client_id
    assert db.query(WorkoutSession).filter_by(user_id=owner).count() == 1

    # Still idempotent after the workout was finished (an offline retry arriving late).
    finish(client, auth_headers, first.json()["id"])
    late = client.post(URL, headers=auth_headers, json={"client_id": client_id})
    assert late.status_code == 200 and late.json()["status"] == "completed"


def test_same_client_id_for_different_users_is_independent(client):
    a, b = headers_for(client, "a@example.com"), headers_for(client, "b@example.com")
    client_id = str(uuid.uuid4())
    first = client.post(URL, headers=a, json={"client_id": client_id})
    second = client.post(URL, headers=b, json={"client_id": client_id})
    assert first.status_code == second.status_code == 201
    assert first.json()["id"] != second.json()["id"]


def test_only_one_active_workout(client, auth_headers):
    active = start(client, auth_headers, name="First")
    conflict = client.post(URL, headers=auth_headers, json={"name": "Second"})
    assert conflict.status_code == 409
    assert conflict.json()["detail"]["active_workout_id"] == active["id"]

    client.patch(f"{URL}/{active['id']}", headers=auth_headers, json={"status": "paused"})
    assert client.post(URL, headers=auth_headers, json={}).status_code == 409  # paused still counts

    finish(client, auth_headers, active["id"])
    assert client.post(URL, headers=auth_headers, json={"name": "Second"}).status_code == 201


def test_get_active(client, auth_headers):
    assert client.get(f"{URL}/active", headers=auth_headers).status_code == 404
    workout = start(client, auth_headers)
    assert client.get(f"{URL}/active", headers=auth_headers).json()["id"] == workout["id"]
    finish(client, auth_headers, workout["id"])
    assert client.get(f"{URL}/active", headers=auth_headers).status_code == 404


def test_started_at_cannot_be_in_the_future(client, auth_headers):
    future = (datetime.now(UTC) + timedelta(hours=2)).isoformat()
    assert client.post(URL, headers=auth_headers, json={"started_at": future}).status_code == 422


def test_pause_resume_and_finish_duration(client, db, auth_headers):
    workout = start(client, auth_headers, started_at=iso(minutes=60))
    paused = client.patch(f"{URL}/{workout['id']}", headers=auth_headers, json={"status": "paused"}).json()
    assert paused["status"] == "paused" and paused["paused_at"] is not None and paused["ended_at"] is None

    # Pretend the pause began 10 minutes ago.
    session = db.get(WorkoutSession, workout["id"])
    session.ended_at = datetime.now(UTC) - timedelta(minutes=10)
    db.flush()

    resumed = client.patch(f"{URL}/{workout['id']}", headers=auth_headers, json={"status": "in_progress"}).json()
    assert resumed["status"] == "in_progress" and resumed["paused_at"] is None
    assert 599 <= resumed["paused_seconds"] <= 605

    # Resuming twice does nothing more.
    again = client.patch(f"{URL}/{workout['id']}", headers=auth_headers, json={"status": "in_progress"}).json()
    assert again["paused_seconds"] == resumed["paused_seconds"]

    done = finish(client, auth_headers, workout["id"])
    assert done["status"] == "completed" and done["ended_at"] is not None
    assert 50 * 60 - 10 <= done["duration_seconds"] <= 50 * 60 + 10
    assert done["new_personal_records"] == []


def test_finishing_while_paused_counts_the_open_pause(client, db, auth_headers):
    workout = start(client, auth_headers, started_at=iso(minutes=30))
    client.patch(f"{URL}/{workout['id']}", headers=auth_headers, json={"status": "paused"})
    session = db.get(WorkoutSession, workout["id"])
    session.ended_at = datetime.now(UTC) - timedelta(minutes=5)
    db.flush()
    done = finish(client, auth_headers, workout["id"])
    assert 295 <= done["paused_seconds"] <= 305
    assert 25 * 60 - 10 <= done["duration_seconds"] <= 25 * 60 + 10


def test_finish_rules(client, auth_headers):
    workout = start(client, auth_headers, started_at=iso(minutes=30))
    early = (datetime.now(UTC) - timedelta(hours=2)).isoformat()
    assert (
        client.post(f"{URL}/{workout['id']}/finish", headers=auth_headers, json={"ended_at": early}).status_code == 422
    )
    finish(client, auth_headers, workout["id"], notes="Felt strong")
    assert client.post(f"{URL}/{workout['id']}/finish", headers=auth_headers).status_code == 409
    assert client.patch(f"{URL}/{workout['id']}", headers=auth_headers, json={"status": "paused"}).status_code == 409
    assert client.get(f"{URL}/{workout['id']}", headers=auth_headers).json()["notes"] == "Felt strong"


def test_edit_completed_workout_times_recomputes_duration(client, auth_headers):
    workout = start(client, auth_headers, started_at=iso(days_ago=1))
    finish(client, auth_headers, workout["id"], ended_at=iso(days_ago=1, minutes=-45))
    started = datetime.fromisoformat(workout["started_at"])
    edited = client.patch(
        f"{URL}/{workout['id']}",
        headers=auth_headers,
        json={
            "name": "Push (edited)",
            "notes": "late entry",
            "ended_at": (started + timedelta(minutes=70)).isoformat(),
        },
    ).json()
    assert edited["name"] == "Push (edited)" and edited["notes"] == "late entry"
    assert edited["duration_seconds"] == 70 * 60

    bad = client.patch(
        f"{URL}/{workout['id']}", headers=auth_headers, json={"started_at": (started + timedelta(hours=3)).isoformat()}
    )
    assert bad.status_code == 422


def test_ended_at_only_editable_on_completed(client, auth_headers):
    workout = start(client, auth_headers)
    response = client.patch(f"{URL}/{workout['id']}", headers=auth_headers, json={"ended_at": iso()})
    assert response.status_code == 422


def test_delete_workout(client, auth_headers):
    workout = start(client, auth_headers)
    assert client.delete(f"{URL}/{workout['id']}", headers=auth_headers).status_code == 204
    assert client.get(f"{URL}/{workout['id']}", headers=auth_headers).status_code == 404
    assert client.get(f"{URL}/active", headers=auth_headers).status_code == 404


def test_repeat_copies_exercises_and_targets(client, db, auth_headers, library):
    owner = user_id(client, auth_headers)
    template = make_template(
        db, owner, [(library["barbell-bench-press"], 2, 5, 8, 180), (library["cable-fly"], 3, 10, 15, 90)]
    )
    source = start(client, auth_headers, template_id=template.id, started_at=iso(days_ago=2))
    bench, fly = source["exercises"]
    log_sets(client, auth_headers, bench, [(135, 5, "warmup"), (185, 8)])
    client.patch(f"{API}/workout-exercises/{fly['id']}", headers=auth_headers, json={"notes": "slow eccentric"})
    finish(client, auth_headers, source["id"], ended_at=iso(days_ago=2, minutes=-60))

    client_id = str(uuid.uuid4())
    response = client.post(f"{URL}/{source['id']}/repeat", headers=auth_headers, json={"client_id": client_id})
    assert response.status_code == 201
    repeat = response.json()
    assert repeat["id"] != source["id"] and repeat["status"] == "in_progress"
    assert repeat["name"] == "Push A" and repeat["template_id"] == template.id
    new_bench, new_fly = repeat["exercises"]
    assert (new_bench["exercise_id"], new_bench["target_sets"], new_bench["rep_min"], new_bench["rep_max"]) == (
        library["barbell-bench-press"],
        2,
        5,
        8,
    )
    # Sets mirror what was actually done (warm-up included), but empty.
    assert [s["set_type"] for s in new_bench["sets"]] == ["warmup", "working"]
    assert all(s["weight"] is None and not s["is_completed"] for s in new_bench["sets"])
    assert new_fly["rest_seconds"] == 90 and len(new_fly["sets"]) == 3
    # Previous performance points at the source workout.
    assert new_bench["previous"]["session_id"] == source["id"]

    retry = client.post(f"{URL}/{source['id']}/repeat", headers=auth_headers, json={"client_id": client_id})
    assert retry.status_code == 200 and retry.json()["id"] == repeat["id"]
    assert client.post(f"{URL}/{source['id']}/repeat", headers=auth_headers, json={}).status_code == 409


def test_other_users_cannot_see_or_change_workouts(client, library):
    owner = headers_for(client, "owner@example.com")
    other = headers_for(client, "other@example.com")
    workout = start(client, owner, name="Mine")
    we = client.post(
        f"{URL}/{workout['id']}/exercises", headers=owner, json={"exercise_id": library["barbell-bench-press"]}
    ).json()
    set_id = we["sets"][0]["id"]

    assert client.get(f"{URL}/{workout['id']}", headers=other).status_code == 404
    assert client.patch(f"{URL}/{workout['id']}", headers=other, json={"name": "x"}).status_code == 404
    assert client.post(f"{URL}/{workout['id']}/finish", headers=other).status_code == 404
    assert client.post(f"{URL}/{workout['id']}/repeat", headers=other).status_code == 404
    assert (
        client.post(
            f"{URL}/{workout['id']}/exercises", headers=other, json={"exercise_id": library["cable-fly"]}
        ).status_code
        == 404
    )
    assert (
        client.put(
            f"{URL}/{workout['id']}/exercise-order", headers=other, json={"workout_exercise_ids": [we["id"]]}
        ).status_code
        == 404
    )
    assert client.patch(f"{API}/workout-exercises/{we['id']}", headers=other, json={"notes": "x"}).status_code == 404
    assert (
        client.post(
            f"{API}/workout-exercises/{we['id']}/replace", headers=other, json={"exercise_id": library["cable-fly"]}
        ).status_code
        == 404
    )
    assert client.post(f"{API}/workout-exercises/{we['id']}/sets", headers=other, json={}).status_code == 404
    assert client.patch(f"{API}/sets/{set_id}", headers=other, json={"reps": 1}).status_code == 404
    assert client.delete(f"{API}/sets/{set_id}", headers=other).status_code == 404
    assert client.delete(f"{API}/workout-exercises/{we['id']}", headers=other).status_code == 404
    assert client.delete(f"{URL}/{workout['id']}", headers=other).status_code == 404
    assert client.get(f"{URL}/active", headers=other).status_code == 404
    assert client.get(URL, headers=other).json()["total"] == 0
    # The other user can start their own workout: the one-active rule is per user.
    assert client.post(URL, headers=other, json={}).status_code == 201

    # Nothing changed for the owner.
    mine = client.get(f"{URL}/{workout['id']}", headers=owner).json()
    assert mine["name"] == "Mine" and len(mine["exercises"][0]["sets"]) == 1
