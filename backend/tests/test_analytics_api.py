"""Analytics endpoints: auth, validation, user isolation and response shape."""

from datetime import UTC, datetime, timedelta

import pytest

from app.analytics.records import update_personal_records
from app.models import Exercise
from app.models.enums import ExerciseCategory, Mechanics, MovementPattern
from tests.analytics_helpers import S, log_workout, make_user

BASE = "/api/v1/analytics"


def days_ago(days: float) -> datetime:
    return datetime.now(UTC) - timedelta(days=days)


@pytest.mark.parametrize(
    "path",
    ["/dashboard", "/volume", "/muscle-groups", "/personal-records", "/body-weight", "/strength?exercise_id=1"],
)
def test_requires_auth(client, path):
    assert client.get(BASE + path).status_code == 401


def test_rejects_unknown_range(client, auth_headers):
    assert client.get(f"{BASE}/dashboard", headers=auth_headers, params={"range": "2w"}).status_code == 422
    assert client.get(f"{BASE}/volume", headers=auth_headers, params={"group_by": "day"}).status_code == 422


def test_empty_history(client, auth_headers, library):
    for r in ("7d", "30d", "90d", "6m", "1y", "all"):
        d = client.get(f"{BASE}/dashboard", headers=auth_headers, params={"range": r}).json()
        assert d["workouts"] == 0 and d["total_volume"] == 0 and d["recent_records"] == []
        assert d["body_weight"]["latest"] is None and d["unit"] == "lb"
    assert (
        client.get(f"{BASE}/dashboard", headers=auth_headers, params={"range": "all"}).json()["workouts_per_week"] == []
    )
    strength = client.get(
        f"{BASE}/strength", headers=auth_headers, params={"exercise_id": library["barbell-bench-press"]}
    ).json()
    assert strength["points"] == [] and strength["summary"]["improvement_pct"] is None
    muscles = client.get(f"{BASE}/muscle-groups", headers=auth_headers).json()
    assert muscles["muscles"] == [] and len(muscles["balance"]) == 3
    assert client.get(f"{BASE}/body-weight", headers=auth_headers).json()["points"] == []
    assert client.get(f"{BASE}/personal-records", headers=auth_headers).json() == []


def test_endpoints_with_data(client, db, library):
    headers, user = make_user(client, db, "api@example.com")
    bench = library["barbell-bench-press"]
    for days, weight in ((10, 175), (3, 180)):
        update_personal_records(db, log_workout(db, user, days_ago(days), [(bench, [S(weight, 8), S(weight, 7)])]))

    d = client.get(f"{BASE}/dashboard", headers=headers, params={"range": "30d"}).json()
    assert d["workouts"] == 2 and d["total_sets"] == 4
    assert d["total_volume"] == 175 * 15 + 180 * 15  # 2625 + 2700

    s = client.get(f"{BASE}/strength", headers=headers, params={"exercise_id": bench, "range": "30d"}).json()
    assert [p["best_e1rm"] for p in s["points"]] == [221.67, 228.0]
    assert s["summary"]["improvement_pct"] == 2.9  # (228 - 221.67) / 221.67

    v = client.get(f"{BASE}/volume", headers=headers, params={"range": "30d", "group_by": "week"}).json()
    assert sum(w["volume"] for w in v["weeks"]) == 5325 and v["group_by"] == "week"

    prs = client.get(f"{BASE}/personal-records", headers=headers, params={"exercise_id": bench, "limit": 3}).json()
    assert len(prs) == 3 and all(p["exercise_name"] == "Barbell Bench Press" for p in prs)

    ex = client.get(f"/api/v1/exercises/{bench}/analytics", headers=headers, params={"range": "all"}).json()
    assert ex["sessions"] == 2 and ex["max_weight"]["weight"] == 180 and ex["total_volume"] == 5325
    assert ex["best_e1rm"]["value"] == 228.0 and ex["e1rm_note"]

    m = client.get(f"{BASE}/muscle-groups", headers=headers, params={"range": "30d"}).json()
    assert m["muscles"][0]["slug"] == "chest" and m["muscles"][0]["direct_sets"] == 4


def test_user_isolation(client, db, library):
    _, alice = make_user(client, db, "alice-a@example.com")
    bob_headers, _ = make_user(client, db, "bob-a@example.com")
    bench = library["barbell-bench-press"]
    update_personal_records(db, log_workout(db, alice, days_ago(2), [(bench, [S(225, 5)])]))

    d = client.get(f"{BASE}/dashboard", headers=bob_headers, params={"range": "all"}).json()
    assert d["workouts"] == 0 and d["recent_records"] == []
    assert client.get(f"{BASE}/personal-records", headers=bob_headers).json() == []
    s = client.get(f"{BASE}/strength", headers=bob_headers, params={"exercise_id": bench}).json()
    assert s["points"] == []

    # Alice's custom exercise is invisible to Bob: 404, not 403.
    custom = Exercise(
        owner_user_id=alice.id,
        slug="alice-press",
        name="Alice Press",
        category=ExerciseCategory.OTHER,
        movement_pattern=MovementPattern.OTHER,
        mechanics=Mechanics.COMPOUND,
    )
    db.add(custom)
    db.flush()
    for url, params in (
        (f"{BASE}/strength", {"exercise_id": custom.id}),
        (f"{BASE}/personal-records", {"exercise_id": custom.id}),
        (f"/api/v1/exercises/{custom.id}/analytics", {}),
    ):
        assert client.get(url, headers=bob_headers, params=params).status_code == 404
