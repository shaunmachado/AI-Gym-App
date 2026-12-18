"""Custom exercises: create, edit, archive, ownership and validation."""

import pytest

from tests.conftest import headers_for

URL = "/api/v1/exercises"


def payload(**overrides) -> dict:
    body = {
        "name": "Landmine Press",
        "category": "barbell",
        "movement_pattern": "vertical_push",
        "mechanics": "compound",
        "difficulty": "intermediate",
        "tracking_method": "weight_reps",
        "equipment": ["barbell", "landmine"],
        "instructions": "Press the bar up and forward.",
        "primary_muscles": ["front_delts"],
        "secondary_muscles": ["triceps", "chest"],
    }
    body.update(overrides)
    return body


def create(client, headers, **overrides) -> dict:
    response = client.post(URL, headers=headers, json=payload(**overrides))
    assert response.status_code == 201, response.text
    return response.json()


def test_create_requires_auth(client):
    assert client.post(URL, json=payload()).status_code == 401


def test_create_custom_exercise(client, auth_headers, library):
    created = create(client, auth_headers, alternative_ids=[library["overhead-barbell-press"]])
    assert created["slug"] == "landmine-press"
    assert created["is_custom"] is True and created["is_archived"] is False
    assert created["primary_muscles"] == ["front_delts"]
    assert set(created["secondary_muscles"]) == {"triceps", "chest"}
    assert created["equipment"] == ["barbell", "landmine"]
    assert created["difficulty"] == "intermediate"
    assert [a["name"] for a in created["alternatives"]] == ["Overhead Barbell Press"]

    detail = client.get(f"{URL}/{created['id']}", headers=auth_headers).json()
    assert detail == created
    mine = client.get(URL, headers=auth_headers, params={"custom_only": True}).json()
    assert [e["id"] for e in mine["items"]] == [created["id"]]


def test_create_uses_defaults_and_trims_name(client, auth_headers, library):
    body = payload(name="  Sissy Squat ", primary_muscles=["quads"], secondary_muscles=[])
    for key in ("difficulty", "tracking_method", "equipment", "instructions"):
        body.pop(key)
    created = client.post(URL, headers=auth_headers, json=body).json()
    assert created["name"] == "Sissy Squat"
    assert created["difficulty"] == "beginner" and created["tracking_method"] == "weight_reps"
    assert created["equipment"] == [] and created["instructions"] is None


def test_global_alternative_does_not_leak_custom_exercise(client, auth_headers, library):
    create(client, auth_headers, alternative_ids=[library["overhead-barbell-press"]])
    other = headers_for(client, "other@example.com")
    for headers in (auth_headers, other):
        alternatives = client.get(f"{URL}/{library['overhead-barbell-press']}", headers=headers).json()["alternatives"]
        assert "Landmine Press" not in [a["name"] for a in alternatives]


def test_custom_alternatives_link_both_ways(client, auth_headers, library):
    first = create(client, auth_headers)
    second = create(client, auth_headers, name="Half-Kneeling Landmine Press", alternative_ids=[first["id"]])
    first_detail = client.get(f"{URL}/{first['id']}", headers=auth_headers).json()
    assert [a["id"] for a in first_detail["alternatives"]] == [second["id"]]

    client.patch(f"{URL}/{second['id']}", headers=auth_headers, json={"alternative_ids": []})
    assert client.get(f"{URL}/{first['id']}", headers=auth_headers).json()["alternatives"] == []


@pytest.mark.parametrize("name", ["Landmine Press", "landmine  press", "LANDMINE-PRESS"])
def test_duplicate_names_conflict(client, auth_headers, library, name):
    create(client, auth_headers)
    response = client.post(URL, headers=auth_headers, json=payload(name=name))
    assert response.status_code == 409
    assert "already exists" in response.json()["detail"]


def test_name_of_library_exercise_conflicts(client, auth_headers, library):
    assert client.post(URL, headers=auth_headers, json=payload(name="Barbell Bench Press")).status_code == 409


def test_same_name_allowed_for_different_users(client, auth_headers, library):
    create(client, auth_headers)
    create(client, headers_for(client, "other@example.com"))


def test_archived_name_still_taken(client, auth_headers, library):
    created = create(client, auth_headers)
    client.patch(f"{URL}/{created['id']}", headers=auth_headers, json={"is_archived": True})
    assert client.post(URL, headers=auth_headers, json=payload()).status_code == 409


@pytest.mark.parametrize(
    ("overrides", "message"),
    [
        ({"primary_muscles": ["not_a_muscle"]}, "Unknown muscle group: not_a_muscle"),
        ({"secondary_muscles": ["wings"]}, "Unknown muscle group: wings"),
        ({"primary_muscles": []}, None),
        ({"primary_muscles": ["chest"], "secondary_muscles": ["chest"]}, "both primary and secondary"),
        ({"name": ""}, None),
        ({"name": "!!!"}, "at least one letter or digit"),
        ({"name": "x" * 121}, None),
        ({"category": "spaceship"}, None),
        ({"mechanics": "complex"}, None),
        ({"tracking_method": "vibes"}, None),
        ({"alternative_ids": [999999]}, "Alternative exercise not found: 999999"),
    ],
)
def test_create_validation(client, auth_headers, library, overrides, message):
    response = client.post(URL, headers=auth_headers, json=payload(**overrides))
    assert response.status_code == 422, response.text
    if message:
        assert message in str(response.json()["detail"])


def test_alternative_must_be_visible(client, auth_headers, library):
    other = headers_for(client, "other@example.com")
    private = create(client, other, name="Secret Press")
    response = client.post(URL, headers=auth_headers, json=payload(alternative_ids=[private["id"]]))
    assert response.status_code == 422


def test_update_custom_exercise(client, auth_headers, library):
    created = create(client, auth_headers)
    response = client.patch(
        f"{URL}/{created['id']}",
        headers=auth_headers,
        json={
            "name": "Single-Arm Landmine Press",
            "category": "other",
            "primary_muscles": ["chest"],
            "instructions": None,
            "equipment": ["landmine", "landmine"],
        },
    )
    assert response.status_code == 200, response.text
    updated = response.json()
    assert updated["name"] == "Single-Arm Landmine Press" and updated["slug"] == "single-arm-landmine-press"
    assert updated["category"] == "other"
    assert updated["primary_muscles"] == ["chest"]
    assert updated["secondary_muscles"] == ["triceps"]  # chest moved from secondary to primary
    assert updated["instructions"] is None
    assert updated["equipment"] == ["landmine"]
    assert updated["movement_pattern"] == "vertical_push"  # untouched


def test_update_keeps_name_and_can_rename_to_same(client, auth_headers, library):
    created = create(client, auth_headers)
    response = client.patch(f"{URL}/{created['id']}", headers=auth_headers, json={"name": "Landmine Press"})
    assert response.status_code == 200
    other = create(client, auth_headers, name="Other Press")
    clash = client.patch(f"{URL}/{other['id']}", headers=auth_headers, json={"name": "landmine press"})
    assert clash.status_code == 409


def test_update_validation(client, auth_headers, library):
    created = create(client, auth_headers)
    url = f"{URL}/{created['id']}"
    assert client.patch(url, headers=auth_headers, json={"name": None}).status_code == 422
    assert client.patch(url, headers=auth_headers, json={"primary_muscles": []}).status_code == 422
    assert client.patch(url, headers=auth_headers, json={"alternative_ids": [created["id"]]}).status_code == 422
    both = client.patch(url, headers=auth_headers, json={"primary_muscles": ["chest"], "secondary_muscles": ["chest"]})
    assert both.status_code == 422
    emptied = client.patch(url, headers=auth_headers, json={"secondary_muscles": ["front_delts"]})
    assert emptied.status_code == 422 and "primary muscle is required" in emptied.json()["detail"]


def test_cannot_edit_library_exercise(client, auth_headers, library):
    response = client.patch(f"{URL}/{library['barbell-bench-press']}", headers=auth_headers, json={"name": "Mine"})
    assert response.status_code == 403
    assert "cannot be edited" in response.json()["detail"]


def test_cannot_edit_other_users_exercise(client, auth_headers, library):
    created = create(client, auth_headers)
    other = headers_for(client, "other@example.com")
    response = client.patch(f"{URL}/{created['id']}", headers=other, json={"is_archived": True})
    assert response.status_code == 404
    assert client.get(f"{URL}/{created['id']}", headers=auth_headers).json()["is_archived"] is False


def test_archive_and_unarchive(client, auth_headers, library):
    created = create(client, auth_headers)
    url = f"{URL}/{created['id']}"
    archived = client.patch(url, headers=auth_headers, json={"is_archived": True}).json()
    assert archived["is_archived"] is True
    assert client.get(URL, headers=auth_headers, params={"q": "landmine"}).json()["total"] == 0
    listed = client.get(URL, headers=auth_headers, params={"q": "landmine", "include_archived": True}).json()
    assert listed["total"] == 1
    assert client.get(url, headers=auth_headers).status_code == 200  # history can still show it

    restored = client.patch(url, headers=auth_headers, json={"is_archived": False}).json()
    assert restored["is_archived"] is False
    assert client.get(URL, headers=auth_headers, params={"q": "landmine"}).json()["total"] == 1


def test_no_delete_endpoint(client, auth_headers, library):
    created = create(client, auth_headers)
    assert client.delete(f"{URL}/{created['id']}", headers=auth_headers).status_code == 405
