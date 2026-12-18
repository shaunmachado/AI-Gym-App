"""Database relationship and integrity tests for the workout data model."""

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import select, text
from sqlalchemy.exc import IntegrityError

from app.auth.security import hash_password
from app.models import (
    Exercise,
    ProgramVersion,
    TemplateExercise,
    User,
    UserPreferences,
    UserProfile,
    WorkoutExercise,
    WorkoutProgram,
    WorkoutSession,
    WorkoutSet,
    WorkoutTemplate,
)
from app.models.enums import ExerciseCategory, Mechanics, MovementPattern, SetType, WeightUnit, WorkoutStatus
from app.seed.__main__ import seed


@pytest.fixture
def user(db) -> User:
    user = User(
        email="model@example.com",
        hashed_password=hash_password("Passw0rd!"),
        profile=UserProfile(),
        preferences=UserPreferences(),
    )
    db.add(user)
    db.flush()
    return user


@pytest.fixture
def bench(db) -> Exercise:
    seed(db)
    return db.scalar(select(Exercise).where(Exercise.slug == "barbell-bench-press"))


def _push_program(db, user, bench) -> WorkoutTemplate:
    push = WorkoutTemplate(user_id=user.id, name="Push A", day_of_week=1, position=0)
    push.exercises.append(
        TemplateExercise(exercise_id=bench.id, position=0, target_sets=2, rep_min=5, rep_max=8, rest_seconds=180)
    )
    program = WorkoutProgram(user_id=user.id, name="Hypertrophy PPL", is_active=True)
    program.versions.append(ProgramVersion(version_number=1, templates=[push]))
    db.add(program)
    db.flush()
    return push


def _start_session(db, user, template: WorkoutTemplate) -> WorkoutSession:
    """Start a session from a template, snapshotting its targets."""
    session = WorkoutSession(user_id=user.id, template_id=template.id, name=template.name, started_at=datetime.now(UTC))
    for planned in template.exercises:
        session.exercises.append(
            WorkoutExercise(
                exercise_id=planned.exercise_id,
                template_exercise_id=planned.id,
                position=planned.position,
                target_sets=planned.target_sets,
                rep_min=planned.rep_min,
                rep_max=planned.rep_max,
                rest_seconds=planned.rest_seconds,
            )
        )
    db.add(session)
    db.flush()
    return session


def test_seed_creates_exercise_library_with_muscles_and_alternatives(db, bench):
    assert bench.category == ExerciseCategory.BARBELL
    assert {m.muscle_group.slug for m in bench.muscles if m.role == "primary"} == {"chest"}
    assert {"dumbbell-bench-press", "machine-chest-press"} <= {alt.slug for alt in bench.alternatives}


def test_program_version_template_relationships(db, user, bench):
    push = _push_program(db, user, bench)
    program = db.scalar(select(WorkoutProgram).where(WorkoutProgram.user_id == user.id))
    assert program.versions[0].templates[0].name == "Push A"
    assert push.exercises[0].exercise.name == "Barbell Bench Press"


def test_template_changes_do_not_modify_completed_workouts(db, user, bench):
    push = _push_program(db, user, bench)
    session = _start_session(db, user, push)
    session.exercises[0].sets.append(
        WorkoutSet(position=0, weight=Decimal("185"), weight_unit=WeightUnit.LB, reps=8, is_completed=True)
    )
    session.status = WorkoutStatus.COMPLETED
    session.ended_at = session.started_at + timedelta(minutes=45)
    db.flush()

    push.name = "Push A (heavy)"
    push.exercises[0].rep_min, push.exercises[0].rep_max, push.exercises[0].target_sets = 3, 5, 4
    db.flush()
    db.expire_all()

    stored = db.get(WorkoutSession, session.id)
    assert stored.name == "Push A"
    assert (stored.exercises[0].target_sets, stored.exercises[0].rep_min, stored.exercises[0].rep_max) == (2, 5, 8)
    assert stored.exercises[0].sets[0].weight == Decimal("185.00")


def test_each_workout_is_stored_independently_and_same_exercise_can_repeat(db, user, bench):
    push = _push_program(db, user, bench)
    first, second = _start_session(db, user, push), _start_session(db, user, push)
    second.exercises.append(WorkoutExercise(exercise_id=bench.id, position=1))  # bench twice in one workout
    db.flush()
    assert first.id != second.id and first.client_id != second.client_id
    assert [we.exercise_id for we in second.exercises] == [bench.id, bench.id]


def test_deleting_a_template_keeps_its_workout_history(db, user, bench):
    push = _push_program(db, user, bench)
    session = _start_session(db, user, push)
    db.delete(push)
    db.flush()
    db.expire_all()
    stored = db.get(WorkoutSession, session.id)
    assert stored is not None and stored.template_id is None
    assert stored.exercises[0].exercise_id == bench.id


def test_sets_are_ordered_by_position_and_cascade_with_the_session(db, user, bench):
    session = WorkoutSession(user_id=user.id, name="Empty workout", started_at=datetime.now(UTC))
    exercise = WorkoutExercise(exercise_id=bench.id, position=0)
    exercise.sets = [
        WorkoutSet(position=1, weight=Decimal("190"), weight_unit=WeightUnit.LB, reps=6),
        WorkoutSet(position=0, set_type=SetType.WARMUP, weight=Decimal("135"), weight_unit=WeightUnit.LB, reps=5),
    ]
    session.exercises.append(exercise)
    db.add(session)
    db.flush()
    db.expire_all()
    assert [s.position for s in db.get(WorkoutSession, session.id).exercises[0].sets] == [0, 1]

    db.delete(db.get(WorkoutSession, session.id))
    db.flush()
    assert db.scalars(select(WorkoutSet)).all() == []


@pytest.mark.parametrize(
    "bad_set",
    [
        {"reps": -1},
        {"rpe": Decimal("11")},
        {"rir": Decimal("-1")},
        {"weight": Decimal("100")},  # weight without a unit
    ],
)
def test_invalid_set_values_are_rejected_by_the_database(db, user, bench, bad_set):
    session = WorkoutSession(user_id=user.id, name="W", started_at=datetime.now(UTC))
    exercise = WorkoutExercise(exercise_id=bench.id, position=0, sets=[WorkoutSet(position=0, **bad_set)])
    session.exercises.append(exercise)
    db.add(session)
    with pytest.raises(IntegrityError):
        db.flush()
    db.rollback()


def test_only_one_active_program_per_user(db, user):
    db.add_all(
        [
            WorkoutProgram(user_id=user.id, name="A", is_active=True),
            WorkoutProgram(user_id=user.id, name="B", is_active=True),
        ]
    )
    with pytest.raises(IntegrityError):
        db.flush()
    db.rollback()


def test_custom_exercise_slug_may_match_global_slug(db, user, bench):
    custom = Exercise(
        owner_user_id=user.id,
        slug=bench.slug,
        name="My Bench Press",
        category=ExerciseCategory.BARBELL,
        movement_pattern=MovementPattern.HORIZONTAL_PUSH,
        mechanics=Mechanics.COMPOUND,
    )
    db.add(custom)
    db.flush()
    duplicate_global = Exercise(
        slug=bench.slug,
        name="Dup",
        category=ExerciseCategory.BARBELL,
        movement_pattern=MovementPattern.HORIZONTAL_PUSH,
        mechanics=Mechanics.COMPOUND,
    )
    db.add(duplicate_global)
    with pytest.raises(IntegrityError):
        db.flush()
    db.rollback()


def test_deleting_a_user_cascades_to_their_data(db, user, bench):
    push = _push_program(db, user, bench)
    _start_session(db, user, push)
    db.delete(user)
    db.flush()
    assert db.scalars(select(WorkoutSession)).all() == []
    assert db.scalars(select(WorkoutProgram)).all() == []
    assert db.get(Exercise, bench.id) is not None  # global library is untouched


def test_deleting_a_user_removes_custom_exercises_used_in_their_workouts(db, user, bench):
    custom = Exercise(
        owner_user_id=user.id,
        slug="spider-curl",
        name="Spider Curl",
        category=ExerciseCategory.DUMBBELL,
        movement_pattern=MovementPattern.ELBOW_FLEXION,
        mechanics=Mechanics.ISOLATION,
    )
    db.add(custom)
    db.flush()
    template = WorkoutTemplate(user_id=user.id, name="Arms")
    template.exercises.append(TemplateExercise(exercise_id=custom.id, position=0))
    session = WorkoutSession(user_id=user.id, name="Arms", started_at=datetime.now(UTC))
    session.exercises.append(WorkoutExercise(exercise_id=custom.id, position=0))
    db.add_all([template, session])
    db.flush()

    db.delete(user)
    db.flush()
    db.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))  # run the deferred checks now
    db.expunge_all()
    assert db.get(Exercise, custom.id) is None


def test_an_exercise_in_use_cannot_be_deleted_directly(db, user, bench):
    session = WorkoutSession(user_id=user.id, name="W", started_at=datetime.now(UTC))
    session.exercises.append(WorkoutExercise(exercise_id=bench.id, position=0))
    db.add(session)
    db.flush()
    db.delete(db.get(Exercise, bench.id))
    db.flush()
    with pytest.raises(IntegrityError):
        db.execute(text("SET CONSTRAINTS ALL IMMEDIATE"))  # the check that would run at commit
