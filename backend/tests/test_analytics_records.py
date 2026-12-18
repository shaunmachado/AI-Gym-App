"""Personal record detection, idempotency, mixed units and rebuilding."""

from decimal import Decimal

from sqlalchemy import func, select

from app.analytics.records import rebuild_personal_records, update_personal_records
from app.models import PersonalRecord
from app.models.enums import RecordType, SetType, WorkoutStatus
from tests.analytics_helpers import S, at, log_workout, make_user

MW, E1, VOL, REPS = (
    RecordType.MAX_WEIGHT,
    RecordType.ESTIMATED_1RM,
    RecordType.MAX_SET_VOLUME,
    RecordType.MAX_REPS_AT_WEIGHT,
)


def summary(records: list[PersonalRecord]) -> set[tuple[RecordType, Decimal, str | None]]:
    return {(r.record_type, r.value, r.weight_unit) for r in records}


def count_records(db, user_id: int) -> int:
    return db.scalar(select(func.count(PersonalRecord.id)).where(PersonalRecord.user_id == user_id))


def test_bench_press_history_with_mixed_units(client, db, library):
    _, user = make_user(client, db, "pr@example.com")
    bench = library["barbell-bench-press"]

    # Session 1: warm-up and an unfinished set are ignored; 175 x 7 is beaten by 175 x 8.
    s1 = log_workout(
        db,
        user,
        at(12, 1),
        [(bench, [S(300, 1, type=SetType.WARMUP), S(175, 8), S(175, 7), S(250, 3, done=False)])],
    )
    first = update_personal_records(db, s1)
    assert summary(first) == {
        (MW, Decimal("175.00"), "lb"),
        (E1, Decimal("221.67"), "lb"),  # 175 x (1 + 8/30)
        (VOL, Decimal("1400.00"), "lb"),  # 175 x 8
        (REPS, Decimal("8"), "lb"),
    }
    assert all(r.achieved_at == s1.started_at and r.exercise_id == bench for r in first)

    s2 = log_workout(db, user, at(12, 4), [(bench, [S(180, 8), S(180, 6)])])
    assert summary(update_personal_records(db, s2)) == {
        (MW, Decimal("180.00"), "lb"),
        (E1, Decimal("228.00"), "lb"),  # 180 x 38/30
        (VOL, Decimal("1440.00"), "lb"),
        (REPS, Decimal("8"), "lb"),
    }

    # 100 kg = 220.46 lb: heavier and a better estimate, but 500 kg of volume (1102 lb) is not a record.
    s3 = log_workout(db, user, at(12, 8), [(bench, [S(100, 5, unit="kg")])])
    assert summary(update_personal_records(db, s3)) == {
        (MW, Decimal("100.00"), "kg"),
        (E1, Decimal("116.67"), "kg"),
        (REPS, Decimal("5"), "kg"),
    }

    # Matching an earlier performance is not a record.
    s4 = log_workout(db, user, at(12, 10), [(bench, [S(175, 8)])])
    assert update_personal_records(db, s4) == []

    # 80 kg x 9: 720 kg of volume (1587.33 lb) beats 1440 lb, and nobody did 9 reps at 80 kg or more.
    # The estimate, 80 x 39/30 = 104 kg, does not beat 116.67 kg.
    s5 = log_workout(db, user, at(12, 12), [(bench, [S(80, 9, unit="kg")])])
    assert summary(update_personal_records(db, s5)) == {
        (VOL, Decimal("720.00"), "kg"),
        (REPS, Decimal("9"), "kg"),
    }

    assert count_records(db, user.id) == 4 + 4 + 3 + 0 + 2

    # After deleting session 3 and rebuilding, 104 kg now beats 228 lb (103.42 kg).
    db.delete(s3)
    db.flush()
    assert rebuild_personal_records(db, user.id) == 4 + 4 + 0 + 3
    s5_records = summary(update_personal_records(db, s5))
    assert (E1, Decimal("104.00"), "kg") in s5_records


def test_update_is_idempotent(client, db, library):
    _, user = make_user(client, db, "idem@example.com")
    session = log_workout(db, user, at(12, 1), [(library["barbell-bench-press"], [S(175, 8)])])
    first = update_personal_records(db, session)
    second = update_personal_records(db, session)
    assert len(first) == 4
    assert sorted(r.id for r in first) == sorted(r.id for r in second)
    assert count_records(db, user.id) == 4


def test_records_follow_edits(client, db, library):
    _, user = make_user(client, db, "edit@example.com")
    session = log_workout(db, user, at(12, 1), [(library["barbell-bench-press"], [S(175, 8), S(185, 5)])])
    update_personal_records(db, session)
    heavy = session.exercises[0].sets[1]
    heavy.weight = Decimal(150)  # the user corrects a typo
    db.flush()
    records = update_personal_records(db, session)
    assert (MW, Decimal("175.00"), "lb") in summary(records)
    assert count_records(db, user.id) == len(records)


def test_incomplete_sessions_have_no_records(client, db, library):
    _, user = make_user(client, db, "open@example.com")
    session = log_workout(
        db, user, at(12, 1), [(library["barbell-bench-press"], [S(175, 8)])], status=WorkoutStatus.IN_PROGRESS
    )
    assert update_personal_records(db, session) == []


def test_tracking_methods(client, db, library):
    _, user = make_user(client, db, "methods@example.com")
    first = log_workout(
        db,
        user,
        at(12, 1),
        [
            (library["push-up"], [S(None, 20)]),
            (library["assisted-pull-up"], [S(50, 8)]),
            (library["barbell-bench-press"], [S(135, 15)]),  # too many reps for an estimate
        ],
    )
    records = summary(update_personal_records(db, first))
    assert (REPS, Decimal("20"), None) in records  # push-ups: most reps
    assert (MW, Decimal("135.00"), "lb") in records
    assert not any(r[0] == E1 for r in records)
    assert len(records) == 1 + 3  # nothing for the assisted pull-up

    second = log_workout(db, user, at(12, 3), [(library["push-up"], [S(None, 25), S(None, 18)])])
    assert summary(update_personal_records(db, second)) == {(REPS, Decimal("25"), None)}


def test_records_are_per_user(client, db, library):
    _, alice = make_user(client, db, "alice@example.com")
    _, bob = make_user(client, db, "bob@example.com")
    bench = library["barbell-bench-press"]
    update_personal_records(db, log_workout(db, alice, at(12, 1), [(bench, [S(300, 5)])]))
    # Bob's lighter lift is still his own record.
    bob_records = update_personal_records(db, log_workout(db, bob, at(12, 2), [(bench, [S(135, 5)])]))
    assert (MW, Decimal("135.00"), "lb") in summary(bob_records)
