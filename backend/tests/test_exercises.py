from app.models import Exercise
from app.models.enums import ExerciseCategory, Mechanics, MovementPattern
from tests.conftest import headers_for

URL = "/api/v1/exercises"


def test_list_requires_auth(client):
    assert client.get(URL).status_code == 401


def test_search_by_name_and_filters(client, auth_headers, library):
    page = client.get(URL, headers=auth_headers, params={"q": "bench"}).json()
    names = [e["name"] for e in page["items"]]
    assert "Barbell Bench Press" in names and "Dumbbell Bench Press" in names
    assert page["total"] == len(names)

    chest_cables = client.get(URL, headers=auth_headers, params={"muscle": "chest", "category": "cable"}).json()
    assert [e["name"] for e in chest_cables["items"]] == ["Cable Fly"]

    primary_biceps = client.get(
        URL, headers=auth_headers, params={"muscle": "biceps", "muscle_role": "primary"}
    ).json()["items"]
    assert all("biceps" in e["primary_muscles"] for e in primary_biceps)
    assert "Lat Pulldown" not in [e["name"] for e in primary_biceps]

    isolation = client.get(URL, headers=auth_headers, params={"mechanics": "isolation", "limit": 200}).json()
    assert all(e["mechanics"] == "isolation" for e in isolation["items"])


def test_pagination(client, auth_headers, library):
    first = client.get(URL, headers=auth_headers, params={"limit": 5}).json()
    second = client.get(URL, headers=auth_headers, params={"limit": 5, "offset": 5}).json()
    assert len(first["items"]) == 5 and first["total"] == len(library)
    assert not {e["id"] for e in first["items"]} & {e["id"] for e in second["items"]}


def test_get_exercise_detail(client, auth_headers, library):
    detail = client.get(f"{URL}/{library['barbell-bench-press']}", headers=auth_headers).json()
    assert detail["primary_muscles"] == ["chest"]
    assert {m["slug"] for m in detail["muscles"]} == {"chest", "front_delts", "triceps"}
    assert "Dumbbell Bench Press" in [a["name"] for a in detail["alternatives"]]
    assert detail["is_custom"] is False


def test_custom_exercises_are_private(client, db, library):
    owner = headers_for(client, "owner@example.com")
    other = headers_for(client, "other@example.com")
    owner_id = client.get("/api/v1/users/me", headers=owner).json()["id"]
    custom = Exercise(
        owner_user_id=owner_id,
        slug="landmine-press",
        name="Landmine Press",
        category=ExerciseCategory.BARBELL,
        movement_pattern=MovementPattern.VERTICAL_PUSH,
        mechanics=Mechanics.COMPOUND,
    )
    db.add(custom)
    db.flush()

    assert client.get(f"{URL}/{custom.id}", headers=owner).json()["is_custom"] is True
    assert client.get(f"{URL}/{custom.id}", headers=other).status_code == 404
    assert "Landmine Press" not in [
        e["name"] for e in client.get(URL, headers=other, params={"q": "landmine"}).json()["items"]
    ]
    mine = client.get(URL, headers=owner, params={"custom_only": True}).json()
    assert [e["name"] for e in mine["items"]] == ["Landmine Press"]


def test_archived_exercises_hidden_by_default(client, auth_headers, db, library):
    db.get(Exercise, library["plank"]).is_archived = True
    db.flush()
    assert client.get(URL, headers=auth_headers, params={"q": "plank"}).json()["total"] == 0
    assert client.get(URL, headers=auth_headers, params={"q": "plank", "include_archived": True}).json()["total"] == 1


def test_muscle_groups(client, auth_headers, library):
    groups = client.get("/api/v1/muscle-groups", headers=auth_headers).json()
    assert "chest" in {g["slug"] for g in groups}
