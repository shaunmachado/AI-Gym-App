from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import func, select

from app.models import WorkoutExercise, WorkoutProgram, WorkoutSession
from app.models.enums import WorkoutStatus
from tests.conftest import headers_for

PROGRAMS = "/api/v1/programs"
TEMPLATES = "/api/v1/templates"


def ppl_body(library: dict[str, int], schedule_type: str = "weekly") -> dict:
    return {
        "name": "Hypertrophy PPL",
        "schedule_type": schedule_type,
        "templates": [
            {
                "name": "Push A",
                "day_of_week": 1,
                "exercises": [
                    {
                        "exercise_id": library["barbell-bench-press"],
                        "target_sets": 2,
                        "rep_min": 5,
                        "rep_max": 8,
                        "rest_seconds": 180,
                    },
                    {"exercise_id": library["cable-fly"], "target_sets": 2, "rep_min": 10, "rep_max": 15},
                ],
            },
            {"name": "Pull A", "day_of_week": 2, "exercises": [{"exercise_id": library["lat-pulldown"]}]},
            {"name": "Legs A", "day_of_week": 3},
        ],
    }


def create_program(client, headers, library, schedule_type: str = "weekly") -> dict:
    response = client.post(PROGRAMS, headers=headers, json=ppl_body(library, schedule_type))
    assert response.status_code == 201, response.text
    return response.json()


def user_id(client, headers) -> int:
    return client.get("/api/v1/users/me", headers=headers).json()["id"]


def log_session(db, uid: int, template: dict, *, status=WorkoutStatus.COMPLETED, days_ago: int = 0) -> WorkoutSession:
    """Insert a session started from `template`, snapshotting its targets (as workout tracking does)."""
    started = datetime.now(UTC) - timedelta(days=days_ago, hours=1)
    session = WorkoutSession(
        user_id=uid,
        template_id=template["id"],
        program_version_id=template["program_version_id"],
        name=template["name"],
        status=status,
        started_at=started,
        ended_at=started + timedelta(minutes=50) if status == WorkoutStatus.COMPLETED else None,
    )
    for ex in template["exercises"]:
        session.exercises.append(
            WorkoutExercise(
                exercise_id=ex["exercise_id"],
                template_exercise_id=ex["id"],
                position=ex["position"],
                target_sets=ex["target_sets"],
                rep_min=ex["rep_min"],
                rep_max=ex["rep_max"],
                rest_seconds=ex["rest_seconds"],
            )
        )
    db.add(session)
    db.flush()
    return session


# ---------------------------------------------------------------- CRUD


def test_requires_auth(client):
    assert client.get(PROGRAMS).status_code == 401
    assert client.get(f"{PROGRAMS}/active/next-workout").status_code == 401


def test_create_program_with_days_and_exercises(client, auth_headers, library):
    program = create_program(client, auth_headers, library)
    assert program["name"] == "Hypertrophy PPL"
    assert program["schedule_type"] == "weekly"
    assert program["is_active"] is False and program["archived_at"] is None
    assert program["current_version_number"] == 1 and program["template_count"] == 3
    days = program["current_version"]["templates"]
    assert [d["name"] for d in days] == ["Push A", "Pull A", "Legs A"]
    assert [d["position"] for d in days] == [0, 1, 2]
    push = days[0]
    assert push["program_id"] == program["id"] and push["program_name"] == "Hypertrophy PPL"
    assert push["program_version_id"] == program["current_version"]["id"]
    bench = push["exercises"][0]
    assert bench["exercise_name"] == "Barbell Bench Press"
    assert (bench["target_sets"], bench["rep_min"], bench["rep_max"], bench["rest_seconds"]) == (2, 5, 8, 180)
    # Missing targets fall back to defaults (3 x 8-12, 90 s).
    pulldown = days[1]["exercises"][0]
    assert (pulldown["target_sets"], pulldown["rep_min"], pulldown["rep_max"], pulldown["rest_seconds"]) == (
        3,
        8,
        12,
        90,
    )


def test_create_program_validation(client, auth_headers, library):
    assert client.post(PROGRAMS, headers=auth_headers, json={"name": ""}).status_code == 422
    assert client.post(PROGRAMS, headers=auth_headers, json={"name": "X", "schedule_type": "daily"}).status_code == 422
    bad_day = {"name": "X", "templates": [{"name": "A", "day_of_week": 8}]}
    assert client.post(PROGRAMS, headers=auth_headers, json=bad_day).status_code == 422
    bad_reps = {
        "name": "X",
        "templates": [{"name": "A", "exercises": [{"exercise_id": library["cable-fly"], "rep_min": 12, "rep_max": 8}]}],
    }
    assert client.post(PROGRAMS, headers=auth_headers, json=bad_reps).status_code == 422
    unknown = {"name": "X", "templates": [{"name": "A", "exercises": [{"exercise_id": 999999}]}]}
    assert client.post(PROGRAMS, headers=auth_headers, json=unknown).status_code == 404


def test_list_update_and_get(client, auth_headers, library):
    program = create_program(client, auth_headers, library)
    listed = client.get(PROGRAMS, headers=auth_headers).json()
    assert [p["id"] for p in listed] == [program["id"]]

    updated = client.patch(
        f"{PROGRAMS}/{program['id']}",
        headers=auth_headers,
        json={"name": "PPL v2", "description": "Six days", "schedule_type": "rotating"},
    ).json()
    assert (updated["name"], updated["description"], updated["schedule_type"]) == ("PPL v2", "Six days", "rotating")
    assert updated["current_version_number"] == 1  # metadata is not versioned
    assert client.patch(f"{PROGRAMS}/{program['id']}", headers=auth_headers, json={"name": None}).status_code == 422
    assert client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).json()["name"] == "PPL v2"


def test_archive_hides_and_deactivates(client, auth_headers, library):
    program = create_program(client, auth_headers, library)
    client.post(f"{PROGRAMS}/{program['id']}/activate", headers=auth_headers)
    assert client.delete(f"{PROGRAMS}/{program['id']}", headers=auth_headers).status_code == 204

    assert client.get(PROGRAMS, headers=auth_headers).json() == []
    archived = client.get(PROGRAMS, headers=auth_headers, params={"include_archived": True}).json()
    assert archived[0]["archived_at"] is not None and archived[0]["is_active"] is False
    # Still readable for history, but cannot be activated until restored.
    assert client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).status_code == 200
    assert client.post(f"{PROGRAMS}/{program['id']}/activate", headers=auth_headers).status_code == 409
    restored = client.post(f"{PROGRAMS}/{program['id']}/restore", headers=auth_headers).json()
    assert restored["archived_at"] is None
    assert client.post(f"{PROGRAMS}/{program['id']}/activate", headers=auth_headers).status_code == 200


def test_activation_is_unique(client, db, auth_headers, library):
    first = create_program(client, auth_headers, library)
    second = create_program(client, auth_headers, library)
    assert client.post(f"{PROGRAMS}/{first['id']}/activate", headers=auth_headers).json()["is_active"] is True
    assert client.post(f"{PROGRAMS}/{second['id']}/activate", headers=auth_headers).json()["is_active"] is True
    assert client.get(f"{PROGRAMS}/{first['id']}", headers=auth_headers).json()["is_active"] is False
    # Activating the active program again is harmless.
    assert client.post(f"{PROGRAMS}/{second['id']}/activate", headers=auth_headers).status_code == 200
    uid = user_id(client, auth_headers)
    active = db.scalar(select(func.count()).where(WorkoutProgram.user_id == uid, WorkoutProgram.is_active.is_(True)))
    assert active == 1
    listed = client.get(PROGRAMS, headers=auth_headers).json()
    assert listed[0]["id"] == second["id"]  # active program first


def test_activation_does_not_touch_other_users(client, library):
    alice = headers_for(client, "alice@example.com")
    bob = headers_for(client, "bob@example.com")
    a = create_program(client, alice, library)
    b = create_program(client, bob, library)
    client.post(f"{PROGRAMS}/{a['id']}/activate", headers=alice)
    client.post(f"{PROGRAMS}/{b['id']}/activate", headers=bob)
    assert client.get(f"{PROGRAMS}/{a['id']}", headers=alice).json()["is_active"] is True


def test_duplicate_program_deep_copies(client, auth_headers, library):
    program = create_program(client, auth_headers, library)
    copy = client.post(f"{PROGRAMS}/{program['id']}/duplicate", headers=auth_headers)
    assert copy.status_code == 201
    copy = copy.json()
    assert copy["id"] != program["id"] and copy["name"] == "Hypertrophy PPL (copy)"
    assert copy["current_version_number"] == 1 and copy["is_active"] is False
    original_days = program["current_version"]["templates"]
    copied_days = copy["current_version"]["templates"]
    assert [d["name"] for d in copied_days] == [d["name"] for d in original_days]
    assert not {d["id"] for d in copied_days} & {d["id"] for d in original_days}
    assert [{k: v for k, v in e.items() if k != "id"} for e in copied_days[0]["exercises"]] == [
        {k: v for k, v in e.items() if k != "id"} for e in original_days[0]["exercises"]
    ]
    # Editing the copy leaves the original untouched.
    client.delete(f"{TEMPLATES}/{copied_days[0]['id']}", headers=auth_headers)
    assert client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).json()["template_count"] == 3


# ---------------------------------------------------------------- ownership


@pytest.mark.parametrize(
    ("method", "suffix", "body"),
    [
        ("get", "", None),
        ("patch", "", {"name": "Mine now"}),
        ("delete", "", None),
        ("post", "/activate", None),
        ("post", "/duplicate", None),
        ("post", "/restore", None),
        ("get", "/versions", None),
    ],
)
def test_other_users_program_is_404(client, library, method, suffix, body):
    owner = headers_for(client, "owner@example.com")
    intruder = headers_for(client, "intruder@example.com")
    program = create_program(client, owner, library)
    kwargs = {"json": body} if body is not None else {}
    response = getattr(client, method)(f"{PROGRAMS}/{program['id']}{suffix}", headers=intruder, **kwargs)
    assert response.status_code == 404
    assert client.get(PROGRAMS, headers=intruder).json() == []
    assert client.get(f"{PROGRAMS}/{program['id']}", headers=owner).json()["name"] == "Hypertrophy PPL"


# ---------------------------------------------------------------- versioning


def test_unused_version_is_edited_in_place(client, auth_headers, library):
    program = create_program(client, auth_headers, library)
    push = program["current_version"]["templates"][0]
    response = client.patch(f"{TEMPLATES}/{push['id']}", headers=auth_headers, json={"name": "Push Heavy"})
    assert response.json()["id"] == push["id"]
    versions = client.get(f"{PROGRAMS}/{program['id']}/versions", headers=auth_headers).json()
    assert len(versions) == 1 and versions[0]["is_current"] and not versions[0]["is_used"]


def test_used_version_is_copied_and_history_is_unchanged(client, db, auth_headers, library):
    program = create_program(client, auth_headers, library)
    v1 = program["current_version"]
    push = v1["templates"][0]
    bench = push["exercises"][0]
    session = log_session(db, user_id(client, auth_headers), push)

    # Changing the bench press targets after a workout creates version 2.
    edited = client.patch(
        f"{TEMPLATES}/{push['id']}/exercises/{bench['id']}",
        headers=auth_headers,
        json={"target_sets": 3, "rep_min": 6, "rep_max": 10},
    )
    assert edited.status_code == 200, edited.text
    edited = edited.json()
    assert edited["id"] != push["id"] and edited["program_version_id"] != v1["id"]
    new_bench = edited["exercises"][0]
    assert new_bench["id"] != bench["id"]
    assert (new_bench["target_sets"], new_bench["rep_min"], new_bench["rep_max"]) == (3, 6, 10)

    current = client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).json()
    assert current["current_version_number"] == 2
    assert [t["name"] for t in current["current_version"]["templates"]] == ["Push A", "Pull A", "Legs A"]

    # The old version and its templates are untouched; the session still points at them.
    old_push = client.get(f"{TEMPLATES}/{push['id']}", headers=auth_headers).json()
    assert old_push == push
    db.expire_all()
    stored = db.get(WorkoutSession, session.id)
    assert stored.template_id == push["id"] and stored.program_version_id == v1["id"]
    snapshot = stored.exercises[0]
    assert (snapshot.target_sets, snapshot.rep_min, snapshot.rep_max) == (2, 5, 8)
    assert snapshot.template_exercise_id == bench["id"]

    # A second edit goes to version 2 in place (it has not been used yet).
    again = client.patch(
        f"{TEMPLATES}/{edited['id']}/exercises/{new_bench['id']}", headers=auth_headers, json={"notes": "Pause reps"}
    ).json()
    assert again["id"] == edited["id"]

    versions = client.get(f"{PROGRAMS}/{program['id']}/versions", headers=auth_headers).json()
    assert [(v["version_number"], v["is_current"], v["is_used"]) for v in versions] == [
        (2, True, False),
        (1, False, True),
    ]
    assert versions[0]["change_summary"] == "Edited Push A"

    # Old versions are history: their days cannot be edited.
    stale = client.patch(f"{TEMPLATES}/{push['id']}", headers=auth_headers, json={"name": "X"})
    assert stale.status_code == 409


def test_in_progress_session_also_freezes_the_version(client, db, auth_headers, library):
    program = create_program(client, auth_headers, library)
    pull = program["current_version"]["templates"][1]
    log_session(db, user_id(client, auth_headers), pull, status=WorkoutStatus.IN_PROGRESS)
    legs = program["current_version"]["templates"][2]
    client.delete(f"{TEMPLATES}/{legs['id']}", headers=auth_headers)
    current = client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).json()
    assert current["current_version_number"] == 2 and current["template_count"] == 2
    assert client.get(f"{TEMPLATES}/{legs['id']}", headers=auth_headers).status_code == 200  # v1 keeps it


def test_adding_a_day_to_a_used_program_creates_a_version(client, db, auth_headers, library):
    program = create_program(client, auth_headers, library)
    log_session(db, user_id(client, auth_headers), program["current_version"]["templates"][0])
    created = client.post(
        TEMPLATES, headers=auth_headers, json={"name": "Arms", "program_id": program["id"], "day_of_week": 5}
    ).json()
    assert created["position"] == 3
    current = client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).json()
    assert current["current_version_number"] == 2 and current["template_count"] == 4
    v1 = client.get(f"{PROGRAMS}/{program['id']}/versions", headers=auth_headers).json()[1]
    assert v1["template_count"] == 3


def test_duplicate_uses_current_version(client, db, auth_headers, library):
    program = create_program(client, auth_headers, library)
    push = program["current_version"]["templates"][0]
    log_session(db, user_id(client, auth_headers), push)
    client.patch(f"{TEMPLATES}/{push['id']}", headers=auth_headers, json={"name": "Push Heavy"})
    copy = client.post(f"{PROGRAMS}/{program['id']}/duplicate", headers=auth_headers).json()
    assert copy["current_version"]["templates"][0]["name"] == "Push Heavy"
    assert copy["current_version_number"] == 1


# ---------------------------------------------------------------- next workout


def next_workout(client, headers, today: date | None = None) -> dict:
    params = {"today": today.isoformat()} if today else {}
    response = client.get(f"{PROGRAMS}/active/next-workout", headers=headers, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_next_workout_without_active_program(client, auth_headers, library):
    create_program(client, auth_headers, library)
    assert next_workout(client, auth_headers) == {"template": None, "reason": "no_active_program"}


def test_next_workout_weekly(client, auth_headers, library):
    program = create_program(client, auth_headers, library)
    client.post(f"{PROGRAMS}/{program['id']}/activate", headers=auth_headers)
    monday = date(2026, 12, 14)
    result = next_workout(client, auth_headers, monday)
    assert result["reason"] == "scheduled_today" and result["template"]["name"] == "Push A"
    assert result["template"]["exercises"][0]["exercise_name"] == "Barbell Bench Press"
    assert next_workout(client, auth_headers, monday + timedelta(days=2))["template"]["name"] == "Legs A"
    assert next_workout(client, auth_headers, monday + timedelta(days=3)) == {"template": None, "reason": "rest_day"}
    # Without ?today the server's UTC date is used.
    assert next_workout(client, auth_headers)["reason"] in {"scheduled_today", "rest_day"}


def test_next_workout_rotating(client, db, auth_headers, library):
    program = create_program(client, auth_headers, library, schedule_type="rotating")
    client.post(f"{PROGRAMS}/{program['id']}/activate", headers=auth_headers)
    days = program["current_version"]["templates"]
    uid = user_id(client, auth_headers)

    first = next_workout(client, auth_headers)
    assert first["reason"] == "next_in_rotation" and first["template"]["name"] == "Push A"

    log_session(db, uid, days[0], days_ago=2)
    assert next_workout(client, auth_headers)["template"]["name"] == "Pull A"
    # Unfinished sessions do not move the rotation.
    log_session(db, uid, days[1], status=WorkoutStatus.IN_PROGRESS)
    assert next_workout(client, auth_headers)["template"]["name"] == "Pull A"

    log_session(db, uid, days[2], days_ago=1)
    assert next_workout(client, auth_headers)["template"]["name"] == "Push A"  # cycles back


def test_next_workout_rotating_across_versions(client, db, auth_headers, library):
    program = create_program(client, auth_headers, library, schedule_type="rotating")
    client.post(f"{PROGRAMS}/{program['id']}/activate", headers=auth_headers)
    days = program["current_version"]["templates"]
    log_session(db, user_id(client, auth_headers), days[0])
    # A structural change after the session makes version 2; rotation continues by day name.
    client.patch(f"{TEMPLATES}/{days[2]['id']}", headers=auth_headers, json={"position": 0})
    result = next_workout(client, auth_headers)
    assert result["template"]["name"] == "Pull A"
    current = client.get(f"{PROGRAMS}/{program['id']}", headers=auth_headers).json()
    assert result["template"]["program_version_id"] == current["current_version"]["id"]


def test_next_workout_rotating_empty_program(client, auth_headers):
    program = client.post(PROGRAMS, headers=auth_headers, json={"name": "Empty", "schedule_type": "rotating"}).json()
    client.post(f"{PROGRAMS}/{program['id']}/activate", headers=auth_headers)
    assert next_workout(client, auth_headers) == {"template": None, "reason": "rest_day"}
