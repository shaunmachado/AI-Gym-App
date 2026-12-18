"""Exercises and sets inside a workout, and previous performance."""

from tests.workout_helpers import API, completed_workout, finish, iso, log_sets, start

URL = f"{API}/workouts"


def _add(client, headers, workout_id, exercise_id, **extra):
    response = client.post(f"{URL}/{workout_id}/exercises", headers=headers, json={"exercise_id": exercise_id, **extra})
    assert response.status_code == 201, response.text
    return response.json()


def _detail(client, headers, workout_id):
    return client.get(f"{URL}/{workout_id}", headers=headers).json()


def test_add_exercise_validates_and_appends(client, auth_headers, library):
    workout = start(client, auth_headers)
    first = _add(client, auth_headers, workout["id"], library["barbell-bench-press"], target_sets=3, rest_seconds=150)
    second = _add(client, auth_headers, workout["id"], library["cable-fly"])
    assert (first["position"], second["position"]) == (0, 1)
    assert len(first["sets"]) == 3 and len(second["sets"]) == 1
    assert first["rest_seconds"] == 150 and first["previous"] is None
    missing = client.post(f"{URL}/{workout['id']}/exercises", headers=auth_headers, json={"exercise_id": 999999})
    assert missing.status_code == 404
    bad_range = client.post(
        f"{URL}/{workout['id']}/exercises",
        headers=auth_headers,
        json={"exercise_id": library["cable-fly"], "rep_min": 12, "rep_max": 8},
    )
    assert bad_range.status_code == 422


def test_log_sets_and_complete(client, auth_headers, library):
    workout = start(client, auth_headers)
    we = _add(client, auth_headers, workout["id"], library["barbell-bench-press"], target_sets=2)
    set_id = we["sets"][0]["id"]

    logged = client.patch(
        f"{API}/sets/{set_id}", headers=auth_headers, json={"weight": 190, "reps": 7, "rir": 0, "is_completed": True}
    ).json()
    assert logged["weight"] == "190.00" and logged["weight_unit"] == "lb" and logged["reps"] == 7
    assert logged["rir"] == "0.0" and logged["rpe"] is None
    assert logged["is_completed"] and logged["completed_at"] is not None

    undone = client.patch(f"{API}/sets/{set_id}", headers=auth_headers, json={"is_completed": False}).json()
    assert undone["is_completed"] is False and undone["completed_at"] is None

    kg = client.patch(f"{API}/sets/{set_id}", headers=auth_headers, json={"weight": 85.5, "weight_unit": "kg"}).json()
    assert (kg["weight"], kg["weight_unit"]) == ("85.50", "kg")

    typed = client.patch(f"{API}/sets/{set_id}", headers=auth_headers, json={"set_type": "amrap", "notes": "grind"})
    assert typed.json()["set_type"] == "amrap" and typed.json()["notes"] == "grind"


def test_set_validation(client, auth_headers, library):
    workout = start(client, auth_headers)
    we = _add(client, auth_headers, workout["id"], library["barbell-bench-press"])
    set_url = f"{API}/sets/{we['sets'][0]['id']}"
    for bad in ({"rir": 11}, {"rpe": 0.5}, {"weight": -5}, {"reps": -1}, {"set_type": "mega"}):
        assert client.patch(set_url, headers=auth_headers, json=bad).status_code == 422, bad
    unitless = client.patch(set_url, headers=auth_headers, json={"weight": 100, "weight_unit": None})
    assert unitless.status_code == 422


def test_new_set_copies_previous_set_in_exercise(client, auth_headers, library):
    workout = start(client, auth_headers)
    we = _add(client, auth_headers, workout["id"], library["barbell-bench-press"])
    client.patch(
        f"{API}/sets/{we['sets'][0]['id']}", headers=auth_headers, json={"weight": 100, "weight_unit": "kg", "reps": 6}
    )
    created = client.post(f"{API}/workout-exercises/{we['id']}/sets", headers=auth_headers, json={}).json()
    assert (created["weight"], created["weight_unit"], created["reps"], created["position"]) == ("100.00", "kg", 6, 1)
    assert created["set_type"] == "working" and created["is_completed"] is False

    # No body at all works too, and explicit values win.
    explicit = client.post(
        f"{API}/workout-exercises/{we['id']}/sets", headers=auth_headers, json={"reps": 3, "set_type": "drop"}
    ).json()
    assert (explicit["weight"], explicit["reps"], explicit["set_type"]) == ("100.00", 3, "drop")
    bare = client.post(f"{API}/workout-exercises/{we['id']}/sets", headers=auth_headers)
    assert bare.status_code == 201 and bare.json()["reps"] == 3


def test_new_set_falls_back_to_previous_performance_then_profile_unit(client, auth_headers, library):
    bench = library["barbell-bench-press"]
    completed_workout(client, auth_headers, 3, [(bench, [(185, 8), (185, 7)])])

    workout = start(client, auth_headers)
    we = _add(client, auth_headers, workout["id"], bench, target_sets=1)
    # The pre-created set is empty, so the new (second) set copies previous set #2.
    created = client.post(f"{API}/workout-exercises/{we['id']}/sets", headers=auth_headers, json={}).json()
    assert (created["weight"], created["weight_unit"], created["reps"]) == ("185.00", "lb", 7)

    fresh = _add(client, auth_headers, workout["id"], library["cable-fly"])
    no_history = client.post(f"{API}/workout-exercises/{fresh['id']}/sets", headers=auth_headers, json={}).json()
    assert no_history["weight"] is None and no_history["weight_unit"] == "lb"


def test_delete_set_renumbers(client, auth_headers, library):
    workout = start(client, auth_headers)
    we = _add(client, auth_headers, workout["id"], library["barbell-bench-press"], target_sets=4)
    ids = [s["id"] for s in we["sets"]]
    assert client.delete(f"{API}/sets/{ids[1]}", headers=auth_headers).status_code == 204
    sets = _detail(client, auth_headers, workout["id"])["exercises"][0]["sets"]
    assert [s["id"] for s in sets] == [ids[0], ids[2], ids[3]]
    assert [s["position"] for s in sets] == [0, 1, 2]
    assert client.delete(f"{API}/sets/{ids[1]}", headers=auth_headers).status_code == 404


def test_reorder_and_move_exercises(client, auth_headers, library):
    workout = start(client, auth_headers)
    a = _add(client, auth_headers, workout["id"], library["barbell-bench-press"])
    b = _add(client, auth_headers, workout["id"], library["cable-fly"])
    c = _add(client, auth_headers, workout["id"], library["barbell-bench-press"])  # same exercise twice

    order_url = f"{URL}/{workout['id']}/exercise-order"
    detail = client.put(order_url, headers=auth_headers, json={"workout_exercise_ids": [c["id"], a["id"], b["id"]]})
    assert [e["id"] for e in detail.json()["exercises"]] == [c["id"], a["id"], b["id"]]
    assert [e["position"] for e in detail.json()["exercises"]] == [0, 1, 2]

    for bad in ([a["id"], b["id"]], [a["id"], a["id"], b["id"]], [a["id"], b["id"], 999999]):
        assert client.put(order_url, headers=auth_headers, json={"workout_exercise_ids": bad}).status_code == 422

    moved = client.patch(f"{API}/workout-exercises/{b['id']}", headers=auth_headers, json={"position": 0}).json()
    assert moved["position"] == 0
    assert [e["id"] for e in _detail(client, auth_headers, workout["id"])["exercises"]] == [b["id"], c["id"], a["id"]]


def test_update_exercise_notes_and_targets(client, auth_headers, library):
    workout = start(client, auth_headers)
    we = _add(client, auth_headers, workout["id"], library["barbell-bench-press"], rep_min=5, rep_max=8)
    url = f"{API}/workout-exercises/{we['id']}"
    updated = client.patch(url, headers=auth_headers, json={"notes": "elbows in", "rest_seconds": 200}).json()
    assert updated["notes"] == "elbows in" and updated["rest_seconds"] == 200
    assert client.patch(url, headers=auth_headers, json={"rep_min": 10}).status_code == 422


def test_replace_exercise_only_without_completed_sets(client, auth_headers, library):
    workout = start(client, auth_headers)
    first = _add(client, auth_headers, workout["id"], library["cable-fly"])
    we = _add(client, auth_headers, workout["id"], library["barbell-bench-press"], target_sets=2)
    client.patch(f"{API}/sets/{we['sets'][0]['id']}", headers=auth_headers, json={"weight": 185, "reps": 8})

    replaced = client.post(
        f"{API}/workout-exercises/{we['id']}/replace",
        headers=auth_headers,
        json={"exercise_id": library["dumbbell-bench-press"]},
    ).json()
    assert replaced["exercise_name"] == "Dumbbell Bench Press" and replaced["position"] == 1
    assert replaced["id"] == we["id"] and len(replaced["sets"]) == 2
    assert replaced["sets"][0]["weight"] is None  # values for the old exercise are cleared

    client.patch(f"{API}/sets/{we['sets'][0]['id']}", headers=auth_headers, json={"weight": 70, "is_completed": True})
    blocked = client.post(
        f"{API}/workout-exercises/{we['id']}/replace", headers=auth_headers, json={"exercise_id": library["cable-fly"]}
    )
    assert blocked.status_code == 409
    missing = client.post(
        f"{API}/workout-exercises/{first['id']}/replace", headers=auth_headers, json={"exercise_id": 999999}
    )
    assert missing.status_code == 404


def test_delete_exercise_renumbers(client, auth_headers, library):
    workout = start(client, auth_headers)
    a = _add(client, auth_headers, workout["id"], library["barbell-bench-press"])
    b = _add(client, auth_headers, workout["id"], library["cable-fly"])
    c = _add(client, auth_headers, workout["id"], library["dumbbell-bench-press"])
    assert client.delete(f"{API}/workout-exercises/{a['id']}", headers=auth_headers).status_code == 204
    exercises = _detail(client, auth_headers, workout["id"])["exercises"]
    assert [(e["id"], e["position"]) for e in exercises] == [(b["id"], 0), (c["id"], 1)]


def test_completed_workouts_can_be_edited(client, auth_headers, library):
    done = completed_workout(client, auth_headers, 1, [(library["barbell-bench-press"], [(185, 8)])])
    we = done["exercises"][0]
    fixed = client.patch(f"{API}/sets/{we['sets'][0]['id']}", headers=auth_headers, json={"reps": 9})
    assert fixed.status_code == 200 and fixed.json()["reps"] == 9
    added = client.post(
        f"{API}/workout-exercises/{we['id']}/sets", headers=auth_headers, json={"is_completed": True}
    ).json()
    assert added["is_completed"] and added["weight"] == "185.00"
    detail = _detail(client, auth_headers, done["id"])
    assert detail["status"] == "completed" and detail["completed_sets"] == 2


def test_previous_performance(client, auth_headers, library):
    bench, fly = library["barbell-bench-press"], library["cable-fly"]
    completed_workout(client, auth_headers, 9, [(bench, [(175, 8), (175, 7)])], name="Old")
    latest = completed_workout(
        client, auth_headers, 5, [(bench, [(185, 8), (185, 7)]), (fly, [(30, 12)])], name="Dec 14"
    )
    completed_workout(client, auth_headers, 3, [(fly, [(35, 12)])], name="Only fly")
    workout = start(client, auth_headers, name="Push")
    we = _add(client, auth_headers, workout["id"], bench)
    previous = we["previous"]
    assert previous["session_id"] == latest["id"] and previous["session_name"] == "Dec 14"
    assert [(s["weight"], s["reps"]) for s in previous["sets"]] == [("185.00", 8), ("185.00", 7)]
    assert len(we["sets"]) == 2  # pre-created from the previous set count

    # Logging sets in the current (in-progress) session never becomes its own "previous".
    log_sets(client, auth_headers, we, [(190, 7)])
    detail = _detail(client, auth_headers, workout["id"])
    assert detail["exercises"][0]["previous"]["session_id"] == latest["id"]

    fly_we = _add(client, auth_headers, workout["id"], fly)
    assert [(s["weight"], s["reps"]) for s in fly_we["previous"]["sets"]] == [("35.00", 12)]


def test_previous_performance_ignores_unfinished_and_later_sessions(client, auth_headers, library):
    bench = library["barbell-bench-press"]
    old = completed_workout(client, auth_headers, 6, [(bench, [(185, 8)])])
    # An older completed workout edited later is not "previous" for workouts before it.
    middle = completed_workout(client, auth_headers, 4, [(bench, [(190, 6)])])
    detail = _detail(client, auth_headers, middle["id"])
    assert detail["exercises"][0]["previous"]["session_id"] == old["id"]
    first = _detail(client, auth_headers, old["id"])
    assert first["exercises"][0]["previous"] is None

    # An in-progress workout with bench is not used as previous performance.
    unfinished = start(client, auth_headers, started_at=iso(days_ago=1))
    _add(client, auth_headers, unfinished["id"], bench)
    log_sets(client, auth_headers, _detail(client, auth_headers, unfinished["id"])["exercises"][0], [(300, 1)])
    client.delete(f"{URL}/{unfinished['id']}", headers=auth_headers)
    now = start(client, auth_headers)
    assert _add(client, auth_headers, now["id"], bench)["previous"]["session_id"] == middle["id"]


def test_previous_performance_matches_repeated_occurrences(client, auth_headers, library):
    bench = library["barbell-bench-press"]
    completed_workout(client, auth_headers, 2, [(bench, [(225, 3)]), (bench, [(155, 12), (155, 10)])])
    workout = start(client, auth_headers)
    heavy = _add(client, auth_headers, workout["id"], bench)
    light = _add(client, auth_headers, workout["id"], bench)
    third = _add(client, auth_headers, workout["id"], bench)
    assert [s["reps"] for s in heavy["previous"]["sets"]] == [3]
    assert [s["reps"] for s in light["previous"]["sets"]] == [12, 10]
    assert [s["reps"] for s in third["previous"]["sets"]] == [12, 10]  # falls back to the last occurrence
    detail = _detail(client, auth_headers, workout["id"])
    assert [[s["reps"] for s in e["previous"]["sets"]] for e in detail["exercises"]] == [[3], [12, 10], [12, 10]]


def test_previous_performance_only_shows_completed_sets(client, auth_headers, library):
    bench = library["barbell-bench-press"]
    workout = start(client, auth_headers, started_at=iso(days_ago=1))
    we = _add(client, auth_headers, workout["id"], bench, target_sets=3)
    log_sets(client, auth_headers, we, [(185, 8)])  # sets 2 and 3 left empty
    finish(client, auth_headers, workout["id"], ended_at=iso(days_ago=1, minutes=-60))
    current = start(client, auth_headers)
    previous = _add(client, auth_headers, current["id"], bench)["previous"]
    assert [(s["weight"], s["reps"]) for s in previous["sets"]] == [("185.00", 8)]
