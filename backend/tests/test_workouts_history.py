"""Workout history list, exercise history and export."""

import csv
import io
from datetime import datetime

from tests.conftest import headers_for
from tests.workout_helpers import API, completed_workout, iso, make_template, start, user_id

URL = f"{API}/workouts"


def test_history_is_newest_first_with_summary(client, auth_headers, library):
    bench, fly = library["barbell-bench-press"], library["cable-fly"]
    old = completed_workout(client, auth_headers, 5, [(bench, [(135, 5, "warmup"), (185, 8), (185, 7)])], name="Push")
    new = completed_workout(client, auth_headers, 1, [(fly, [(30, 12)])], name="Chest pump")
    active = start(client, auth_headers, name="Today")

    page = client.get(URL, headers=auth_headers).json()
    assert page["total"] == 3
    assert [w["id"] for w in page["items"]] == [active["id"], new["id"], old["id"]]
    push = page["items"][2]
    assert push["exercise_names"] == ["Barbell Bench Press"]
    assert push["completed_sets"] == 3
    assert push["volume"] == "2775.00" and push["volume_unit"] == "lb"  # warm-up excluded
    assert push["duration_seconds"] == 3600


def test_history_filters_and_pagination(client, db, auth_headers, library):
    bench, fly = library["barbell-bench-press"], library["cable-fly"]
    owner = user_id(client, auth_headers)
    template = make_template(db, owner, [(bench, 1, 5, 8, 120)], name="Push A")
    from_template = start(client, auth_headers, template_id=template.id, started_at=iso(days_ago=10))
    client.post(
        f"{URL}/{from_template['id']}/finish", headers=auth_headers, json={"ended_at": iso(days_ago=10, minutes=-50)}
    )
    completed_workout(client, auth_headers, 6, [(fly, [(30, 12)])], name="Fly day")
    completed_workout(client, auth_headers, 2, [(bench, [(185, 8)])], name="Bench day")
    start(client, auth_headers, name="Current")

    def ids(**params):
        return [w["name"] for w in client.get(URL, headers=auth_headers, params=params).json()["items"]]

    assert ids(status="completed") == ["Bench day", "Fly day", "Push A"]
    assert ids(status="in_progress") == ["Current"]
    assert ids(exercise_id=bench) == ["Bench day", "Push A"]
    assert ids(template_id=template.id) == ["Push A"]
    assert ids(q="DAY") == ["Bench day", "Fly day"]
    assert ids(q="%") == []
    assert ids(date_from=iso(days_ago=7), date_to=iso(days_ago=1)) == ["Bench day", "Fly day"]
    assert ids(limit=2, offset=1) == ["Bench day", "Fly day"]
    assert client.get(URL, headers=auth_headers, params={"limit": 0}).status_code == 422


def test_exercise_history(client, auth_headers, library):
    bench, fly = library["barbell-bench-press"], library["cable-fly"]
    completed_workout(client, auth_headers, 16, [(bench, [(175, 8), (175, 7)])], name="Dec 1")
    completed_workout(client, auth_headers, 12, [(fly, [(30, 12)])], name="No bench")
    twice = completed_workout(
        client, auth_headers, 8, [(bench, [(185, 7), (185, 6)]), (bench, [(135, 12, "backoff")])], name="Dec 9"
    )
    current = start(client, auth_headers)  # in progress: not history
    client.post(f"{URL}/{current['id']}/exercises", headers=auth_headers, json={"exercise_id": bench})

    page = client.get(f"{API}/exercises/{bench}/history", headers=auth_headers).json()
    assert page["total"] == 2
    latest, first = page["items"]
    assert latest["session_id"] == twice["id"] and latest["session_name"] == "Dec 9"
    assert [(s["weight"], s["reps"]) for s in latest["sets"]] == [("185.00", 7), ("185.00", 6), ("135.00", 12)]
    assert latest["volume"] == str(185 * 7 + 185 * 6 + 135 * 12) + ".00"
    assert first["volume"] == "2625.00" and first["volume_unit"] == "lb"

    second_page = client.get(f"{API}/exercises/{bench}/history", headers=auth_headers, params={"limit": 1, "offset": 1})
    assert [e["session_name"] for e in second_page.json()["items"]] == ["Dec 1"]
    assert client.get(f"{API}/exercises/999999/history", headers=auth_headers).status_code == 404


def test_exercise_history_converts_to_profile_unit(client, auth_headers, library):
    bench = library["barbell-bench-press"]
    workout = start(client, auth_headers, started_at=iso(days_ago=1))
    we = client.post(f"{URL}/{workout['id']}/exercises", headers=auth_headers, json={"exercise_id": bench}).json()
    client.patch(
        f"{API}/sets/{we['sets'][0]['id']}",
        headers=auth_headers,
        json={"weight": 100, "weight_unit": "kg", "reps": 5, "is_completed": True},
    )
    client.post(f"{URL}/{workout['id']}/finish", headers=auth_headers)
    lb = client.get(f"{API}/exercises/{bench}/history", headers=auth_headers).json()["items"][0]
    assert lb["volume_unit"] == "lb" and lb["volume"] == "1102.31"  # 500 kg = 1102.31 lb

    client.patch(f"{API}/users/me", headers=auth_headers, json={"weight_unit": "kg"})
    kg = client.get(f"{API}/exercises/{bench}/history", headers=auth_headers).json()["items"][0]
    assert kg["volume_unit"] == "kg" and kg["volume"] == "500.00"


def test_exercise_history_is_per_user(client, library):
    bench = library["barbell-bench-press"]
    owner = headers_for(client, "owner@example.com")
    other = headers_for(client, "other@example.com")
    completed_workout(client, owner, 1, [(bench, [(185, 8)])])
    assert client.get(f"{API}/exercises/{bench}/history", headers=other).json()["total"] == 0


def test_export_csv_and_json(client, auth_headers, library):
    bench, fly = library["barbell-bench-press"], library["cable-fly"]
    done = completed_workout(
        client, auth_headers, 2, [(bench, [(135, 5, "warmup"), (185, 8)]), (fly, [(30, 12)])], name="Push"
    )
    client.patch(
        f"{API}/sets/{done['exercises'][0]['sets'][1]['id']}",
        headers=auth_headers,
        json={"rir": 1, "notes": "solid, fast"},
    )
    start(client, auth_headers, name="In progress")  # not exported

    response = client.get(f"{URL}/export", headers=auth_headers, params={"format": "csv"})
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/csv")
    assert "attachment" in response.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(response.text)))
    assert [(r["exercise"], r["set_number"], r["set_type"], r["weight"], r["unit"], r["reps"]) for r in rows] == [
        ("Barbell Bench Press", "1", "warmup", "135", "lb", "5"),
        ("Barbell Bench Press", "2", "working", "185", "lb", "8"),
        ("Cable Fly", "1", "working", "30", "lb", "12"),
    ]
    assert rows[1]["rir"] == "1" and rows[1]["notes"] == "solid, fast" and rows[1]["workout"] == "Push"
    assert datetime.fromisoformat(rows[0]["date"]) == datetime.fromisoformat(done["started_at"])

    data = client.get(f"{URL}/export", headers=auth_headers, params={"format": "json"}).json()
    assert len(data) == 1 and data[0]["name"] == "Push"
    assert [e["exercise_name"] for e in data[0]["exercises"]] == ["Barbell Bench Press", "Cable Fly"]

    assert client.get(f"{URL}/export", headers=auth_headers, params={"format": "xml"}).status_code == 422
    other = headers_for(client, "other@example.com")
    assert client.get(f"{URL}/export", headers=other).json() == []
