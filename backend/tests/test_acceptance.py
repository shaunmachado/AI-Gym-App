"""The spec's critical acceptance test (Section 14), steps 1-9 and 14, end to end through the API.

Steps 10-13 (the AI reads the bench press history, recommends a progression, and the user
accepts or rejects it) belong to Phases 6-7 and are added to this test when the AI coach is built.
"""

from datetime import UTC, datetime, timedelta

import pytest

from tests.conftest import PASSWORD

API = "/api/v1"
# Bench press sessions (weight, [reps per set]), one per week.
SESSIONS = [(185, [6, 5]), (185, [7, 6]), (185, [8, 7]), (185, [8, 8])]


def _do_workout(client, headers, template_id, started_at, weight, reps):
    workout = client.post(
        f"{API}/workouts", headers=headers, json={"template_id": template_id, "started_at": started_at.isoformat()}
    )
    assert workout.status_code == 201, workout.text
    detail = workout.json()
    bench = detail["exercises"][0]
    assert bench["exercise_name"] == "Barbell Bench Press"
    assert len(bench["sets"]) == 2  # target sets pre-created
    for s, r in zip(bench["sets"], reps, strict=True):
        patched = client.patch(
            f"{API}/sets/{s['id']}",
            headers=headers,
            json={"weight": weight, "weight_unit": "lb", "reps": r, "is_completed": True},
        )
        assert patched.status_code == 200, patched.text
    finished = client.post(
        f"{API}/workouts/{detail['id']}/finish",
        headers=headers,
        json={"ended_at": (started_at + timedelta(minutes=50)).isoformat()},
    )
    assert finished.status_code == 200, finished.text
    return detail, finished.json()


def test_critical_acceptance_workflow(client, library):
    # 1. A user creates an account.
    assert (
        client.post(f"{API}/auth/register", json={"email": "ppl@example.com", "password": PASSWORD}).status_code == 201
    )
    token = client.post(f"{API}/auth/login", json={"email": "ppl@example.com", "password": PASSWORD}).json()
    headers = {"Authorization": f"Bearer {token['access_token']}"}

    # 2. The user selects hypertrophy as their goal.
    goals = client.put(f"{API}/users/me/goals", headers=headers, json={"goals": ["hypertrophy"]})
    assert goals.status_code == 200 and goals.json()[0]["goal"] == "hypertrophy"

    # 3-5. A Push/Pull/Legs program; bench press on Push day, 2 sets of 5-8.
    bench_id = library["barbell-bench-press"]
    program = client.post(
        f"{API}/programs",
        headers=headers,
        json={
            "name": "Hypertrophy PPL",
            "schedule_type": "weekly",
            "templates": [
                {
                    "name": "Push",
                    "day_of_week": 1,
                    "exercises": [
                        {"exercise_id": bench_id, "target_sets": 2, "rep_min": 5, "rep_max": 8, "rest_seconds": 180}
                    ],
                },
                {"name": "Pull", "day_of_week": 2, "exercises": [{"exercise_id": library["lat-pulldown"]}]},
                {"name": "Legs", "day_of_week": 3, "exercises": [{"exercise_id": library["barbell-back-squat"]}]},
            ],
        },
    )
    assert program.status_code == 201, program.text
    program_id = program.json()["id"]
    assert client.post(f"{API}/programs/{program_id}/activate", headers=headers).status_code == 200
    templates = client.get(f"{API}/templates", headers=headers, params={"program_id": program_id}).json()
    push = next(t for t in templates if t["name"] == "Push")
    assert (push["exercises"][0]["target_sets"], push["exercises"][0]["rep_min"], push["exercises"][0]["rep_max"]) == (
        2,
        5,
        8,
    )

    # 6-8. Several workouts, each stored independently; previous performance appears next time.
    start = datetime.now(UTC) - timedelta(weeks=len(SESSIONS))
    workout_ids, first_records = [], None
    for i, (weight, reps) in enumerate(SESSIONS):
        detail, finished = _do_workout(client, headers, push["id"], start + timedelta(weeks=i), weight, reps)
        workout_ids.append(detail["id"])
        previous = detail["exercises"][0]["previous"]
        if i == 0:
            assert previous is None
            first_records = finished["new_personal_records"]
        else:
            prev_weight, prev_reps = SESSIONS[i - 1]
            assert [s["reps"] for s in previous["sets"]] == prev_reps
            assert all(float(s["weight"]) == prev_weight for s in previous["sets"])
    assert len(set(workout_ids)) == len(SESSIONS)
    assert first_records, "the first finished workout sets personal records"

    history = client.get(f"{API}/exercises/{bench_id}/history", headers=headers).json()
    assert len(history["items"]) == len(SESSIONS)

    # 9. Analytics show accurate progress.
    strength = client.get(
        f"{API}/analytics/strength", headers=headers, params={"exercise_id": bench_id, "range": "all"}
    ).json()
    assert [p["volume"] for p in strength["points"]] == [185 * sum(r) for _, r in SESSIONS]  # 2035 ... 2960
    assert strength["summary"]["max_weight"] == 185
    assert strength["summary"]["best_e1rm"] == pytest.approx(185 * (30 + 8) / 30, abs=0.01)
    dashboard = client.get(f"{API}/analytics/dashboard", headers=headers, params={"range": "all"}).json()
    assert dashboard["workouts"] == len(SESSIONS)
    assert dashboard["total_volume"] == sum(185 * sum(r) for _, r in SESSIONS)
    records = client.get(f"{API}/analytics/personal-records", headers=headers, params={"exercise_id": bench_id}).json()
    assert records and all(r["exercise_id"] == bench_id for r in records)

    # 14. Changing the template later leaves historical workouts unchanged.
    template_exercise_id = push["exercises"][0]["id"]
    changed = client.patch(
        f"{API}/templates/{push['id']}/exercises/{template_exercise_id}",
        headers=headers,
        json={"target_sets": 3, "rep_min": 6, "rep_max": 10},
    )
    assert changed.status_code == 200, changed.text
    for workout_id, (weight, reps) in zip(workout_ids, SESSIONS, strict=True):
        stored = client.get(f"{API}/workouts/{workout_id}", headers=headers).json()
        bench = stored["exercises"][0]
        assert (bench["target_sets"], bench["rep_min"], bench["rep_max"]) == (2, 5, 8)
        assert [s["reps"] for s in bench["sets"]] == reps
        assert all(float(s["weight"]) == weight for s in bench["sets"])
        assert stored["name"] == "Push"

    # The next Push workout uses the new targets.
    new_push = next(
        t
        for t in client.get(f"{API}/templates", headers=headers, params={"program_id": program_id}).json()
        if t["name"] == "Push"
    )
    nxt = client.post(f"{API}/workouts", headers=headers, json={"template_id": new_push["id"]}).json()
    assert (nxt["exercises"][0]["target_sets"], nxt["exercises"][0]["rep_min"]) == (3, 6)
    assert len(nxt["exercises"][0]["sets"]) == 3


def test_editing_a_completed_workout_rebuilds_personal_records(client, auth_headers, library):
    bench_id = library["barbell-bench-press"]
    template = client.post(
        f"{API}/templates",
        headers=auth_headers,
        json={"name": "Bench day", "exercises": [{"exercise_id": bench_id, "target_sets": 2}]},
    ).json()
    start = datetime.now(UTC) - timedelta(days=3)
    detail, finished = _do_workout(client, auth_headers, template["id"], start, 200, [5, 5])
    max_weight = [r for r in finished["new_personal_records"] if r["record_type"] == "max_weight"]
    assert float(max_weight[0]["value"]) == 200

    # Correct a typo: it was 190, not 200.
    for s in detail["exercises"][0]["sets"]:
        client.patch(f"{API}/sets/{s['id']}", headers=auth_headers, json={"weight": 190})
    records = client.get(
        f"{API}/analytics/personal-records", headers=auth_headers, params={"exercise_id": bench_id}
    ).json()
    assert [r["value"] for r in records if r["record_type"] == "max_weight"] == [190]

    client.delete(f"{API}/workouts/{detail['id']}", headers=auth_headers)
    assert client.get(f"{API}/analytics/personal-records", headers=auth_headers).json() == []
