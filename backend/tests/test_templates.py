import pytest

from app.models import Exercise, ExercisePreference, WorkoutSession
from app.models.enums import ExerciseCategory, Mechanics, MovementPattern
from tests.conftest import headers_for
from tests.test_programs import PROGRAMS, create_program, log_session, user_id

TEMPLATES = "/api/v1/templates"

TEMPLATE_KEYS = {
    "id",
    "name",
    "program_id",
    "program_name",
    "program_version_id",
    "day_of_week",
    "position",
    "notes",
    "exercises",
}
EXERCISE_KEYS = {
    "id",
    "exercise_id",
    "exercise_name",
    "position",
    "target_sets",
    "rep_min",
    "rep_max",
    "rest_seconds",
    "superset_group",
    "notes",
}


def standalone(client, headers, library, name: str = "Quick Arms") -> dict:
    response = client.post(
        TEMPLATES,
        headers=headers,
        json={
            "name": name,
            "exercises": [
                {"exercise_id": library["barbell-curl"], "target_sets": 3, "rep_min": 8, "rep_max": 12},
                {"exercise_id": library["triceps-pushdown"], "target_sets": 3, "rep_min": 10, "rep_max": 15},
                {"exercise_id": library["lateral-raise"], "target_sets": 2, "rep_min": 12, "rep_max": 20},
            ],
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def add(client, headers, template_id: int, **body) -> dict:
    response = client.post(f"{TEMPLATES}/{template_id}/exercises", headers=headers, json=body)
    assert response.status_code == 201, response.text
    return response.json()


# ---------------------------------------------------------------- listing and the contract shape


def test_list_templates_contract_shape(client, auth_headers, library):
    program = create_program(client, auth_headers, library)
    quick = standalone(client, auth_headers, library)

    # No active program: only standalone templates.
    assert [t["id"] for t in client.get(TEMPLATES, headers=auth_headers).json()] == [quick["id"]]

    client.post(f"{PROGRAMS}/{program['id']}/activate", headers=auth_headers)
    listed = client.get(TEMPLATES, headers=auth_headers).json()
    assert [t["name"] for t in listed] == ["Push A", "Pull A", "Legs A", "Quick Arms"]
    for template in listed:
        assert set(template) == TEMPLATE_KEYS
        for exercise in template["exercises"]:
            assert set(exercise) == EXERCISE_KEYS
    assert listed[3]["program_id"] is None and listed[3]["program_name"] is None
    assert listed[3]["program_version_id"] is None

    only_program = client.get(TEMPLATES, headers=auth_headers, params={"program_id": program["id"]}).json()
    assert [t["name"] for t in only_program] == ["Push A", "Pull A", "Legs A"]

    detail = client.get(f"{TEMPLATES}/{listed[0]['id']}", headers=auth_headers).json()
    assert detail == listed[0]


def test_list_templates_of_inactive_program_and_old_versions_hidden(client, db, auth_headers, library):
    program = create_program(client, auth_headers, library)
    push = program["current_version"]["templates"][0]
    log_session(db, user_id(client, auth_headers), push)
    client.patch(f"{TEMPLATES}/{push['id']}", headers=auth_headers, json={"name": "Push Heavy"})
    listed = client.get(TEMPLATES, headers=auth_headers, params={"program_id": program["id"]}).json()
    assert [t["name"] for t in listed] == ["Push Heavy", "Pull A", "Legs A"]
    assert push["id"] not in {t["id"] for t in listed}


# ---------------------------------------------------------------- template CRUD


def test_standalone_template_crud(client, auth_headers, library):
    quick = standalone(client, auth_headers, library)
    assert [e["position"] for e in quick["exercises"]] == [0, 1, 2]

    updated = client.patch(
        f"{TEMPLATES}/{quick['id']}", headers=auth_headers, json={"name": "Arms", "day_of_week": 5, "notes": "Pump"}
    ).json()
    assert (updated["id"], updated["name"], updated["day_of_week"], updated["notes"]) == (
        quick["id"],
        "Arms",
        5,
        "Pump",
    )
    cleared = client.patch(f"{TEMPLATES}/{quick['id']}", headers=auth_headers, json={"day_of_week": None}).json()
    assert cleared["day_of_week"] is None
    assert client.patch(f"{TEMPLATES}/{quick['id']}", headers=auth_headers, json={"day_of_week": 0}).status_code == 422
    assert client.patch(f"{TEMPLATES}/{quick['id']}", headers=auth_headers, json={"name": None}).status_code == 422

    assert client.delete(f"{TEMPLATES}/{quick['id']}", headers=auth_headers).status_code == 204
    assert client.get(f"{TEMPLATES}/{quick['id']}", headers=auth_headers).status_code == 404


def test_add_day_to_program(client, auth_headers, library):
    program = create_program(client, auth_headers, library)
    created = client.post(
        TEMPLATES, headers=auth_headers, json={"name": "Arms", "program_id": program["id"], "day_of_week": 6}
    )
    assert created.status_code == 201
    created = created.json()
    assert created["program_id"] == program["id"] and created["position"] == 3
    assert created["program_version_id"] == program["current_version"]["id"]


def test_move_day_position(client, auth_headers, library):
    program = create_program(client, auth_headers, library)
    legs = program["current_version"]["templates"][2]
    moved = client.patch(f"{TEMPLATES}/{legs['id']}", headers=auth_headers, json={"position": 0}).json()
    assert moved["position"] == 0
    days = client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).json()["current_version"]["templates"]
    assert [(d["name"], d["position"]) for d in days] == [("Legs A", 0), ("Push A", 1), ("Pull A", 2)]
    # Positions past the end clamp to the last slot.
    client.patch(f"{TEMPLATES}/{legs['id']}", headers=auth_headers, json={"position": 99})
    days = client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).json()["current_version"]["templates"]
    assert [d["name"] for d in days] == ["Push A", "Pull A", "Legs A"]


def test_delete_day_renumbers(client, auth_headers, library):
    program = create_program(client, auth_headers, library)
    push = program["current_version"]["templates"][0]
    assert client.delete(f"{TEMPLATES}/{push['id']}", headers=auth_headers).status_code == 204
    days = client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).json()["current_version"]["templates"]
    assert [(d["name"], d["position"]) for d in days] == [("Pull A", 0), ("Legs A", 1)]


def test_delete_standalone_template_keeps_session(client, db, auth_headers, library):
    quick = standalone(client, auth_headers, library)
    session = log_session(db, user_id(client, auth_headers), quick)
    client.delete(f"{TEMPLATES}/{quick['id']}", headers=auth_headers)
    db.expire_all()
    stored = db.get(WorkoutSession, session.id)
    assert stored.template_id is None and stored.name == "Quick Arms"
    assert [e.target_sets for e in stored.exercises] == [3, 3, 2]


def test_duplicate_template(client, auth_headers, library):
    program = create_program(client, auth_headers, library)
    push = program["current_version"]["templates"][0]
    copy = client.post(f"{TEMPLATES}/{push['id']}/duplicate", headers=auth_headers)
    assert copy.status_code == 201
    copy = copy.json()
    assert copy["name"] == "Push A (copy)" and copy["position"] == 1
    assert [e["exercise_id"] for e in copy["exercises"]] == [e["exercise_id"] for e in push["exercises"]]
    days = client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).json()["current_version"]["templates"]
    assert [d["name"] for d in days] == ["Push A", "Push A (copy)", "Pull A", "Legs A"]

    quick = standalone(client, auth_headers, library)
    quick_copy = client.post(f"{TEMPLATES}/{quick['id']}/duplicate", headers=auth_headers).json()
    assert quick_copy["program_id"] is None and len(quick_copy["exercises"]) == 3


# ---------------------------------------------------------------- template exercises


def test_add_exercise_appends_with_explicit_targets(client, auth_headers, library):
    quick = standalone(client, auth_headers, library)
    result = add(
        client,
        auth_headers,
        quick["id"],
        exercise_id=library["cable-fly"],
        target_sets=4,
        rep_min=10,
        rep_max=15,
        rest_seconds=60,
        superset_group=1,
        notes="Squeeze",
    )
    fly = result["exercises"][-1]
    assert fly["position"] == 3 and fly["exercise_name"] == "Cable Fly"
    assert (fly["target_sets"], fly["rep_min"], fly["rep_max"], fly["rest_seconds"]) == (4, 10, 15, 60)
    assert (fly["superset_group"], fly["notes"]) == (1, "Squeeze")


def test_add_exercise_defaults_from_preferences(client, db, auth_headers, library):
    quick = standalone(client, auth_headers, library)
    # Built-in defaults first.
    plain = add(client, auth_headers, quick["id"], exercise_id=library["cable-fly"])["exercises"][-1]
    assert (plain["target_sets"], plain["rep_min"], plain["rep_max"], plain["rest_seconds"]) == (3, 8, 12, 90)

    # General preferences override the built-in defaults.
    client.patch(
        "/api/v1/users/me/preferences",
        headers=auth_headers,
        json={
            "preferred_sets_per_exercise": 4,
            "preferred_rep_min": 6,
            "preferred_rep_max": 10,
            "default_rest_seconds": 120,
        },
    )
    general = add(client, auth_headers, quick["id"], exercise_id=library["cable-fly"])["exercises"][-1]
    assert (general["target_sets"], general["rep_min"], general["rep_max"], general["rest_seconds"]) == (4, 6, 10, 120)

    # A per-exercise preference overrides both, field by field.
    db.add(
        ExercisePreference(
            user_id=user_id(client, auth_headers), exercise_id=library["cable-fly"], rep_min=12, rep_max=20
        )
    )
    db.flush()
    specific = add(client, auth_headers, quick["id"], exercise_id=library["cable-fly"])["exercises"][-1]
    assert (specific["target_sets"], specific["rep_min"], specific["rep_max"], specific["rest_seconds"]) == (
        4,
        12,
        20,
        120,
    )

    # Explicit values win; a lone explicit bound outside the fallback range moves the other bound.
    explicit = add(client, auth_headers, quick["id"], exercise_id=library["cable-fly"], rep_min=25)["exercises"][-1]
    assert (explicit["rep_min"], explicit["rep_max"]) == (25, 25)


def test_add_exercise_validation(client, db, auth_headers, library):
    quick = standalone(client, auth_headers, library)
    url = f"{TEMPLATES}/{quick['id']}/exercises"
    assert client.post(url, headers=auth_headers, json={"exercise_id": 999999}).status_code == 404
    bad = {"exercise_id": library["cable-fly"], "target_sets": 0}
    assert client.post(url, headers=auth_headers, json=bad).status_code == 422
    bad = {"exercise_id": library["cable-fly"], "rep_min": 15, "rep_max": 10}
    assert client.post(url, headers=auth_headers, json=bad).status_code == 422

    # Another user's custom exercise is invisible; an archived one cannot be added.
    other = headers_for(client, "other@example.com")
    foreign = Exercise(
        owner_user_id=user_id(client, other),
        slug="secret-press",
        name="Secret Press",
        category=ExerciseCategory.MACHINE,
        movement_pattern=MovementPattern.HORIZONTAL_PUSH,
        mechanics=Mechanics.COMPOUND,
    )
    archived = Exercise(
        owner_user_id=user_id(client, auth_headers),
        slug="old-press",
        name="Old Press",
        category=ExerciseCategory.MACHINE,
        movement_pattern=MovementPattern.HORIZONTAL_PUSH,
        mechanics=Mechanics.COMPOUND,
        is_archived=True,
    )
    db.add_all([foreign, archived])
    db.flush()
    assert client.post(url, headers=auth_headers, json={"exercise_id": foreign.id}).status_code == 404
    assert client.post(url, headers=auth_headers, json={"exercise_id": archived.id}).status_code == 422


def test_update_exercise(client, auth_headers, library):
    quick = standalone(client, auth_headers, library)
    curl = quick["exercises"][0]
    url = f"{TEMPLATES}/{quick['id']}/exercises/{curl['id']}"
    updated = client.patch(
        url, headers=auth_headers, json={"target_sets": 2, "rep_max": 15, "superset_group": 2, "notes": "Slow"}
    )
    assert updated.status_code == 200
    row = updated.json()["exercises"][0]
    assert (row["id"], row["target_sets"], row["rep_min"], row["rep_max"]) == (curl["id"], 2, 8, 15)
    assert (row["superset_group"], row["notes"]) == (2, "Slow")

    cleared = client.patch(url, headers=auth_headers, json={"superset_group": None, "rest_seconds": None}).json()
    assert cleared["exercises"][0]["superset_group"] is None and cleared["exercises"][0]["rest_seconds"] is None

    swapped = client.patch(url, headers=auth_headers, json={"exercise_id": library["hammer-curl"]}).json()
    assert swapped["exercises"][0]["exercise_name"] == "Hammer Curl"

    # rep_min above the stored rep_max is rejected.
    assert client.patch(url, headers=auth_headers, json={"rep_min": 20}).status_code == 422
    assert client.patch(url, headers=auth_headers, json={"target_sets": None}).status_code == 422
    assert client.patch(url, headers=auth_headers, json={"exercise_id": 999999}).status_code == 404
    missing = f"{TEMPLATES}/{quick['id']}/exercises/999999"
    assert client.patch(missing, headers=auth_headers, json={"notes": "x"}).status_code == 404


def test_delete_exercise_renumbers(client, auth_headers, library):
    quick = standalone(client, auth_headers, library)
    middle = quick["exercises"][1]
    result = client.delete(f"{TEMPLATES}/{quick['id']}/exercises/{middle['id']}", headers=auth_headers)
    assert result.status_code == 200
    assert [(e["exercise_name"], e["position"]) for e in result.json()["exercises"]] == [
        ("Barbell Curl", 0),
        ("Lateral Raise", 1),
    ]
    again = client.delete(f"{TEMPLATES}/{quick['id']}/exercises/{middle['id']}", headers=auth_headers)
    assert again.status_code == 404


def test_exercise_ids_must_belong_to_the_template(client, auth_headers, library):
    first = standalone(client, auth_headers, library)
    second = standalone(client, auth_headers, library, name="Other")
    foreign_row = second["exercises"][0]["id"]
    url = f"{TEMPLATES}/{first['id']}/exercises/{foreign_row}"
    assert client.patch(url, headers=auth_headers, json={"notes": "x"}).status_code == 404
    assert client.delete(url, headers=auth_headers).status_code == 404


# ---------------------------------------------------------------- reorder


def test_reorder_exercises(client, auth_headers, library):
    quick = standalone(client, auth_headers, library)
    ids = [e["id"] for e in quick["exercises"]]
    url = f"{TEMPLATES}/{quick['id']}/exercise-order"
    result = client.put(url, headers=auth_headers, json={"template_exercise_ids": [ids[2], ids[0], ids[1]]})
    assert result.status_code == 200
    assert [(e["id"], e["position"]) for e in result.json()["exercises"]] == [(ids[2], 0), (ids[0], 1), (ids[1], 2)]


@pytest.mark.parametrize(
    "order",
    [
        lambda ids: ids[:2],  # missing one
        lambda ids: [*ids, ids[0]],  # duplicate
        lambda ids: [ids[0], ids[1], 999999],  # unknown id
        lambda ids: [],
    ],
)
def test_reorder_validation(client, auth_headers, library, order):
    quick = standalone(client, auth_headers, library)
    ids = [e["id"] for e in quick["exercises"]]
    response = client.put(
        f"{TEMPLATES}/{quick['id']}/exercise-order", headers=auth_headers, json={"template_exercise_ids": order(ids)}
    )
    assert response.status_code == 422
    unchanged = client.get(f"{TEMPLATES}/{quick['id']}", headers=auth_headers).json()
    assert [e["id"] for e in unchanged["exercises"]] == ids


def test_reorder_in_used_version_maps_ids(client, db, auth_headers, library):
    program = create_program(client, auth_headers, library)
    push = program["current_version"]["templates"][0]
    log_session(db, user_id(client, auth_headers), push)
    ids = [e["id"] for e in push["exercises"]]
    result = client.put(
        f"{TEMPLATES}/{push['id']}/exercise-order", headers=auth_headers, json={"template_exercise_ids": ids[::-1]}
    ).json()
    assert result["id"] != push["id"]
    assert [e["exercise_name"] for e in result["exercises"]] == ["Cable Fly", "Barbell Bench Press"]
    old = client.get(f"{TEMPLATES}/{push['id']}", headers=auth_headers).json()
    assert [e["exercise_name"] for e in old["exercises"]] == ["Barbell Bench Press", "Cable Fly"]


def test_reorder_with_same_order_does_not_create_a_version(client, db, auth_headers, library):
    program = create_program(client, auth_headers, library)
    push = program["current_version"]["templates"][0]
    log_session(db, user_id(client, auth_headers), push)
    ids = [e["id"] for e in push["exercises"]]
    result = client.put(
        f"{TEMPLATES}/{push['id']}/exercise-order", headers=auth_headers, json={"template_exercise_ids": ids}
    ).json()
    assert result["id"] == push["id"]
    assert client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).json()["current_version_number"] == 1


# ---------------------------------------------------------------- ownership


def test_other_users_templates_are_404(client, library):
    owner = headers_for(client, "owner@example.com")
    intruder = headers_for(client, "intruder@example.com")
    program = create_program(client, owner, library)
    push = program["current_version"]["templates"][0]
    row = push["exercises"][0]["id"]
    base = f"{TEMPLATES}/{push['id']}"

    assert client.get(TEMPLATES, headers=intruder).json() == []
    assert client.get(TEMPLATES, headers=intruder, params={"program_id": program["id"]}).status_code == 404
    assert client.get(base, headers=intruder).status_code == 404
    assert client.patch(base, headers=intruder, json={"name": "x"}).status_code == 404
    assert client.post(f"{base}/duplicate", headers=intruder).status_code == 404
    assert (
        client.post(f"{base}/exercises", headers=intruder, json={"exercise_id": library["cable-fly"]}).status_code
        == 404
    )
    assert client.patch(f"{base}/exercises/{row}", headers=intruder, json={"notes": "x"}).status_code == 404
    assert client.delete(f"{base}/exercises/{row}", headers=intruder).status_code == 404
    assert (
        client.put(f"{base}/exercise-order", headers=intruder, json={"template_exercise_ids": [row]}).status_code == 404
    )
    assert client.delete(base, headers=intruder).status_code == 404
    # Adding a day to someone else's program is also 404.
    response = client.post(TEMPLATES, headers=intruder, json={"name": "Sneaky", "program_id": program["id"]})
    assert response.status_code == 404

    unchanged = client.get(base, headers=owner).json()
    assert unchanged == push
