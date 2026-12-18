"""Per-exercise preferences and progression parameters."""

import pytest

from tests.conftest import headers_for

URL = "/api/v1/exercises"
LIST_URL = "/api/v1/exercise-preferences"

FULL = {
    "status": "preferred",
    "target_sets": 3,
    "rep_min": 6,
    "rep_max": 10,
    "rest_seconds": 150,
    "weight_increment": "2.5",
    "weight_unit": "kg",
    "notes": "Pause on the chest.",
}


def test_requires_auth(client, library):
    assert client.get(f"{URL}/{library['barbell-bench-press']}/preference").status_code == 401
    assert client.get(LIST_URL).status_code == 401


def test_defaults_when_not_saved(client, auth_headers, library):
    pref = client.get(f"{URL}/{library['barbell-bench-press']}/preference", headers=auth_headers).json()
    assert pref == {
        "exercise_id": library["barbell-bench-press"],
        "exercise_name": "Barbell Bench Press",
        "status": "neutral",
        "target_sets": None,
        "rep_min": None,
        "rep_max": None,
        "rest_seconds": None,
        "weight_increment": None,
        "weight_unit": None,
        "notes": None,
        "updated_at": None,
    }
    assert client.get(LIST_URL, headers=auth_headers).json() == []


def test_save_read_and_replace(client, auth_headers, library):
    url = f"{URL}/{library['barbell-bench-press']}/preference"
    saved = client.put(url, headers=auth_headers, json=FULL)
    assert saved.status_code == 200, saved.text
    body = saved.json()
    assert body["status"] == "preferred" and body["rep_min"] == 6 and body["rep_max"] == 10
    assert float(body["weight_increment"]) == 2.5 and body["weight_unit"] == "kg"
    assert body["updated_at"] is not None
    assert client.get(url, headers=auth_headers).json() == body

    # PUT replaces everything: omitted fields return to their defaults.
    replaced = client.put(url, headers=auth_headers, json={"status": "avoid", "notes": "Shoulder pain"}).json()
    assert replaced["status"] == "avoid" and replaced["notes"] == "Shoulder pain"
    assert replaced["rep_min"] is None and replaced["weight_increment"] is None

    listed = client.get(LIST_URL, headers=auth_headers).json()
    assert [(p["exercise_name"], p["status"]) for p in listed] == [("Barbell Bench Press", "avoid")]


def test_list_is_ordered_and_per_user(client, auth_headers, library):
    client.put(f"{URL}/{library['plank']}/preference", headers=auth_headers, json={"status": "preferred"})
    client.put(f"{URL}/{library['barbell-bench-press']}/preference", headers=auth_headers, json={"rep_min": 5})
    other = headers_for(client, "other@example.com")
    client.put(f"{URL}/{library['lat-pulldown']}/preference", headers=other, json={"status": "avoid"})

    names = [p["exercise_name"] for p in client.get(LIST_URL, headers=auth_headers).json()]
    assert names == ["Barbell Bench Press", "Plank"]
    assert [p["exercise_name"] for p in client.get(LIST_URL, headers=other).json()] == ["Lat Pulldown"]
    # Each user has their own preference for the same exercise.
    assert client.get(f"{URL}/{library['plank']}/preference", headers=other).json()["status"] == "neutral"


@pytest.mark.parametrize(
    "body",
    [
        {"rep_min": 12, "rep_max": 8},
        {"weight_increment": "2.5"},
        {"weight_unit": "lb"},
        {"weight_increment": "0", "weight_unit": "kg"},
        {"weight_increment": "-1", "weight_unit": "kg"},
        {"target_sets": 0},
        {"rep_min": 0},
        {"rest_seconds": -5},
        {"rest_seconds": 99999},
        {"status": "love"},
        {"weight_unit": "stone", "weight_increment": "1"},
    ],
)
def test_validation(client, auth_headers, library, body):
    url = f"{URL}/{library['barbell-bench-press']}/preference"
    assert client.put(url, headers=auth_headers, json=body).status_code == 422


def test_equal_rep_range_allowed(client, auth_headers, library):
    url = f"{URL}/{library['barbell-bench-press']}/preference"
    assert client.put(url, headers=auth_headers, json={"rep_min": 5, "rep_max": 5}).status_code == 200


def test_unknown_or_private_exercise_is_404(client, auth_headers, library):
    owner = headers_for(client, "owner@example.com")
    private = client.post(
        URL,
        headers=owner,
        json={
            "name": "Secret Row",
            "category": "cable",
            "movement_pattern": "horizontal_pull",
            "mechanics": "compound",
            "primary_muscles": ["upper_back"],
        },
    ).json()
    assert client.put(f"{URL}/{private['id']}/preference", headers=owner, json={"rep_min": 8}).status_code == 200

    for url in (f"{URL}/{private['id']}/preference", f"{URL}/999999/preference"):
        assert client.get(url, headers=auth_headers).status_code == 404
        assert client.put(url, headers=auth_headers, json={"status": "avoid"}).status_code == 404


def test_blank_notes_saved_as_null(client, auth_headers, library):
    url = f"{URL}/{library['barbell-bench-press']}/preference"
    assert client.put(url, headers=auth_headers, json={"notes": "   "}).json()["notes"] is None
