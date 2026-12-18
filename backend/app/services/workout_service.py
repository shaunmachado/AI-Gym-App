"""Live workout tracking and workout history.

Rules kept here (not in the router) so AI tools and background jobs can reuse them:

* A session snapshots its template (name, program version, each exercise's targets)
  when it starts, so later template edits never change it.
* A user has at most one active (in-progress or paused) session.
* `client_id` makes starting a session idempotent for offline clients.
* While a session is paused, `ended_at` holds the moment the pause began (the model
  has no separate column for it). Resuming adds the pause length to
  `paused_seconds` and clears `ended_at`; the API exposes it as `paused_at`.
* `duration_seconds = ended_at - started_at - paused_seconds` when a session finishes.
* Finishing a session stores its personal records. Editing or deleting a completed
  session rebuilds the user's records, because later records may depend on it.
"""

import csv
import io
import uuid
from collections import defaultdict
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime
from decimal import Decimal

from sqlalchemy.orm import Session

from app.analytics.records import rebuild_personal_records, update_personal_records
from app.models import PersonalRecord, User, WorkoutExercise, WorkoutSession, WorkoutSet
from app.models.enums import SetType, WeightUnit, WorkoutStatus
from app.repositories import workout_repository
from app.repositories.workout_repository import ACTIVE_STATUSES
from app.schemas.workout import (
    ExerciseHistoryEntry,
    PreviousPerformance,
    PreviousSet,
    SetCreate,
    SetUpdate,
    WorkoutDetail,
    WorkoutExerciseAdd,
    WorkoutExerciseRead,
    WorkoutExerciseUpdate,
    WorkoutFinish,
    WorkoutRepeat,
    WorkoutSetRead,
    WorkoutStart,
    WorkoutSummary,
    WorkoutUpdate,
)
from app.services import exercise_service
from app.utils.errors import ConflictError, NotFoundError, UnprocessableError
from app.utils.units import convert, round_weight

DEFAULT_REST_SECONDS = 120
DEFAULT_WORKOUT_NAME = "Workout"
CSV_COLUMNS = ["date", "workout", "exercise", "set_number", "set_type", "weight", "unit", "reps", "rir", "rpe", "notes"]


class ActiveWorkoutExistsError(ConflictError):
    detail = "A workout is already in progress"

    def __init__(self, session_id: int) -> None:
        super().__init__()
        self.session_id = session_id


# ---------- helpers ----------


def _commit(db: Session, user: User, session: WorkoutSession) -> None:
    """Commit a change to a session, rebuilding personal records if it changed history."""
    if session.status == WorkoutStatus.COMPLETED:
        db.flush()
        rebuild_personal_records(db, user.id)
    db.commit()


def _now() -> datetime:
    return datetime.now(UTC)


def _aware(value: datetime) -> datetime:
    """Treat naive datetimes from clients as UTC."""
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


def profile_unit(user: User) -> WeightUnit:
    return user.profile.weight_unit if user.profile is not None else WeightUnit.LB


def _default_rest(user: User) -> int:
    prefs = user.preferences
    return prefs.default_rest_seconds if prefs is not None and prefs.default_rest_seconds else DEFAULT_REST_SECONDS


def _seconds(delta_end: datetime, delta_start: datetime) -> int:
    return max(0, int((delta_end - delta_start).total_seconds()))


def counts_for_volume(s: WorkoutSet) -> bool:
    return s.is_completed and s.set_type != SetType.WARMUP


def sets_volume(sets: Iterable[WorkoutSet], unit: WeightUnit) -> Decimal:
    """Sum of weight x reps of completed non-warmup sets, converted to `unit`."""
    total = Decimal(0)
    for s in sets:
        if counts_for_volume(s) and s.weight is not None and s.reps and s.weight_unit is not None:
            total += convert(s.weight, s.weight_unit, unit) * s.reps
    return round_weight(total)


def _ordered(exercises: Iterable[WorkoutExercise]) -> list[WorkoutExercise]:
    return sorted(exercises, key=lambda we: (we.position, we.id or 0))


def _ordered_sets(sets: Iterable[WorkoutSet]) -> list[WorkoutSet]:
    return sorted(sets, key=lambda s: (s.position, s.id or 0))


def _renumber(items: Sequence[WorkoutExercise] | Sequence[WorkoutSet]) -> None:
    for position, item in enumerate(items):
        item.position = position


def _get_session(db: Session, user: User, session_id: int) -> WorkoutSession:
    session = workout_repository.get_session(db, user.id, session_id)
    if session is None:
        raise NotFoundError("Workout not found")
    return session


def _get_workout_exercise(db: Session, user: User, workout_exercise_id: int) -> WorkoutExercise:
    we = workout_repository.get_workout_exercise(db, user.id, workout_exercise_id)
    if we is None:
        raise NotFoundError("Workout exercise not found")
    return we


def _get_set(db: Session, user: User, set_id: int) -> WorkoutSet:
    s = workout_repository.get_set(db, user.id, set_id)
    if s is None:
        raise NotFoundError("Set not found")
    return s


def _empty_sets(count: int, unit: WeightUnit, set_types: Sequence[SetType] | None = None) -> list[WorkoutSet]:
    types = list(set_types) if set_types else [SetType.WORKING] * count
    return [WorkoutSet(position=i, set_type=t, weight_unit=unit) for i, t in enumerate(types)]


# ---------- starting sessions ----------


def _check_can_start(db: Session, user: User, client_id: uuid.UUID | None) -> WorkoutSession | None:
    """Return the existing session for a retried `client_id`, or raise if another session is active."""
    workout_repository.lock_user(db, user.id)
    if client_id is not None:
        existing = workout_repository.get_by_client_id(db, user.id, client_id)
        if existing is not None:
            return existing
    active = workout_repository.get_active(db, user.id)
    if active is not None:
        raise ActiveWorkoutExistsError(active.id)
    return None


def _new_session(user: User, name: str, client_id: uuid.UUID | None, started_at: datetime | None) -> WorkoutSession:
    started = _aware(started_at) if started_at else _now()
    if started > _now():
        raise UnprocessableError("started_at cannot be in the future")
    return WorkoutSession(
        user_id=user.id,
        client_id=client_id or uuid.uuid4(),
        name=name,
        status=WorkoutStatus.IN_PROGRESS,
        started_at=started,
        paused_seconds=0,
    )


def start_workout(db: Session, user: User, data: WorkoutStart) -> tuple[WorkoutSession, bool]:
    """Start a session. Returns (session, created); created is False for an idempotent retry."""
    existing = _check_can_start(db, user, data.client_id)
    if existing is not None:
        return existing, False

    unit = profile_unit(user)
    if data.template_id is not None:
        template = workout_repository.get_template(db, user.id, data.template_id)
        if template is None:
            raise NotFoundError("Template not found")
        session = _new_session(user, data.name or template.name, data.client_id, data.started_at)
        session.template_id = template.id
        session.program_version_id = template.program_version_id
        for position, planned in enumerate(sorted(template.exercises, key=lambda te: te.position)):
            session.exercises.append(
                WorkoutExercise(
                    exercise_id=planned.exercise_id,
                    template_exercise_id=planned.id,
                    position=position,
                    target_sets=planned.target_sets,
                    rep_min=planned.rep_min,
                    rep_max=planned.rep_max,
                    rest_seconds=planned.rest_seconds,
                    superset_group=planned.superset_group,
                    notes=planned.notes,
                    sets=_empty_sets(planned.target_sets or 1, unit),
                )
            )
    else:
        session = _new_session(user, data.name or DEFAULT_WORKOUT_NAME, data.client_id, data.started_at)

    db.add(session)
    db.commit()
    return _get_session(db, user, session.id), True


def repeat_workout(db: Session, user: User, source_id: int, data: WorkoutRepeat) -> tuple[WorkoutSession, bool]:
    """Start a new session with the exercises and targets of a past one (empty sets)."""
    source = _get_session(db, user, source_id)
    existing = _check_can_start(db, user, data.client_id)
    if existing is not None:
        return existing, False

    unit = profile_unit(user)
    session = _new_session(user, source.name, data.client_id, data.started_at)
    session.template_id = source.template_id
    session.program_version_id = source.program_version_id
    for position, old in enumerate(_ordered(source.exercises)):
        done = [s for s in _ordered_sets(old.sets) if s.is_completed]
        set_types = [s.set_type for s in done] or None
        session.exercises.append(
            WorkoutExercise(
                exercise_id=old.exercise_id,
                template_exercise_id=old.template_exercise_id,
                position=position,
                target_sets=old.target_sets,
                rep_min=old.rep_min,
                rep_max=old.rep_max,
                rest_seconds=old.rest_seconds,
                superset_group=old.superset_group,
                sets=_empty_sets(old.target_sets or len(old.sets) or 1, unit, set_types),
            )
        )
    db.add(session)
    db.commit()
    return _get_session(db, user, session.id), True


# ---------- reading ----------


def get_workout(db: Session, user: User, session_id: int) -> WorkoutSession:
    return _get_session(db, user, session_id)


def get_active_workout(db: Session, user: User) -> WorkoutSession:
    session = workout_repository.get_active(db, user.id)
    if session is None:
        raise NotFoundError("No active workout")
    return session


def list_workouts(
    db: Session,
    user: User,
    *,
    status: WorkoutStatus | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    exercise_id: int | None = None,
    template_id: int | None = None,
    query: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[Sequence[WorkoutSession], int]:
    return workout_repository.search(
        db,
        user.id,
        status=status,
        date_from=_aware(date_from) if date_from else None,
        date_to=_aware(date_to) if date_to else None,
        exercise_id=exercise_id,
        template_id=template_id,
        query=query,
        limit=limit,
        offset=offset,
    )


# ---------- updating sessions ----------


def update_workout(db: Session, user: User, session_id: int, data: WorkoutUpdate) -> WorkoutSession:
    session = _get_session(db, user, session_id)
    changes = data.model_dump(exclude_unset=True)
    active = session.status in ACTIVE_STATUSES
    now = _now()

    if changes.get("name") is not None:
        session.name = changes["name"]
    if "notes" in changes:
        session.notes = changes["notes"]

    status = changes.get("status")
    if status is not None:
        if not active:
            raise ConflictError("Only an active workout can be paused or resumed")
        if status == WorkoutStatus.PAUSED and session.status == WorkoutStatus.IN_PROGRESS:
            session.status = WorkoutStatus.PAUSED
            session.ended_at = now  # pause start, see module docstring
        elif status == WorkoutStatus.IN_PROGRESS and session.status == WorkoutStatus.PAUSED:
            paused_at = session.ended_at or now
            session.paused_seconds += _seconds(now, paused_at)
            session.ended_at = None
            session.status = WorkoutStatus.IN_PROGRESS

    if changes.get("ended_at") is not None:
        if session.status != WorkoutStatus.COMPLETED:
            raise UnprocessableError("ended_at can only be edited on a completed workout")
        session.ended_at = _aware(changes["ended_at"])
    if changes.get("started_at") is not None:
        session.started_at = _aware(changes["started_at"])

    bound = session.ended_at or now
    if session.started_at > bound:
        raise UnprocessableError("started_at must be before the end (or pause) of the workout")
    if session.status == WorkoutStatus.COMPLETED and session.ended_at is not None:
        session.duration_seconds = max(0, _seconds(session.ended_at, session.started_at) - session.paused_seconds)

    _commit(db, user, session)
    return _get_session(db, user, session.id)


def delete_workout(db: Session, user: User, session_id: int) -> None:
    session = _get_session(db, user, session_id)
    completed = session.status == WorkoutStatus.COMPLETED
    db.delete(session)
    if completed:
        db.flush()
        rebuild_personal_records(db, user.id)
    db.commit()


def finish_workout(
    db: Session, user: User, session_id: int, data: WorkoutFinish
) -> tuple[WorkoutSession, list[PersonalRecord]]:
    """Complete the session and record its duration. Returns (session, new personal records)."""
    session = _get_session(db, user, session_id)
    if session.status == WorkoutStatus.COMPLETED:
        raise ConflictError("Workout is already finished")
    now = _now()
    ended = _aware(data.ended_at) if data.ended_at else now
    if ended < session.started_at:
        raise UnprocessableError("ended_at must not be before started_at")
    if session.status == WorkoutStatus.PAUSED and session.ended_at is not None:
        session.paused_seconds += _seconds(max(ended, session.ended_at), session.ended_at)
    session.status = WorkoutStatus.COMPLETED
    session.ended_at = ended
    session.duration_seconds = max(0, _seconds(ended, session.started_at) - session.paused_seconds)
    if data.notes is not None:
        session.notes = data.notes
    db.flush()

    records = update_personal_records(db, session)

    db.commit()
    return _get_session(db, user, session.id), records


# ---------- exercises in a session ----------


def add_exercise(db: Session, user: User, session_id: int, data: WorkoutExerciseAdd) -> WorkoutExercise:
    session = _get_session(db, user, session_id)
    exercise = exercise_service.get_visible_exercise(db, user, data.exercise_id)
    previous = _pick(previous_performance(db, user, session, [exercise.id]), exercise.id, 0)
    set_count = data.target_sets or (len(previous.sets) if previous and previous.sets else 1)
    we = WorkoutExercise(
        exercise_id=exercise.id,
        position=len(session.exercises),
        target_sets=data.target_sets,
        rep_min=data.rep_min,
        rep_max=data.rep_max,
        rest_seconds=data.rest_seconds,
        superset_group=data.superset_group,
        notes=data.notes,
        sets=_empty_sets(set_count, profile_unit(user)),
    )
    we.exercise = exercise
    session.exercises.append(we)
    _commit(db, user, session)
    return _get_workout_exercise(db, user, we.id)


def update_workout_exercise(
    db: Session, user: User, workout_exercise_id: int, data: WorkoutExerciseUpdate
) -> WorkoutExercise:
    we = _get_workout_exercise(db, user, workout_exercise_id)
    changes = data.model_dump(exclude_unset=True)
    rep_min = changes.get("rep_min", we.rep_min)
    rep_max = changes.get("rep_max", we.rep_max)
    if rep_min is not None and rep_max is not None and rep_min > rep_max:
        raise UnprocessableError("rep_min must not exceed rep_max")
    position = changes.pop("position", None)
    for field, value in changes.items():
        setattr(we, field, value)
    if position is not None:
        siblings = [e for e in _ordered(we.session.exercises) if e.id != we.id]
        siblings.insert(min(position, len(siblings)), we)
        _renumber(siblings)
    _commit(db, user, we.session)
    return _get_workout_exercise(db, user, we.id)


def reorder_exercises(db: Session, user: User, session_id: int, ids: list[int]) -> WorkoutSession:
    session = _get_session(db, user, session_id)
    by_id = {we.id: we for we in session.exercises}
    if len(ids) != len(set(ids)) or set(ids) != set(by_id):
        raise UnprocessableError("workout_exercise_ids must list every exercise of the workout exactly once")
    _renumber([by_id[i] for i in ids])
    db.commit()
    return _get_session(db, user, session.id)


def replace_exercise(db: Session, user: User, workout_exercise_id: int, exercise_id: int) -> WorkoutExercise:
    """Swap the exercise in place. Not allowed once a set has been completed."""
    we = _get_workout_exercise(db, user, workout_exercise_id)
    if any(s.is_completed for s in we.sets):
        raise ConflictError("Cannot replace an exercise that already has completed sets")
    exercise = exercise_service.get_visible_exercise(db, user, exercise_id)
    we.exercise_id = exercise.id
    we.exercise = exercise
    for s in we.sets:  # values typed for the old exercise no longer apply
        s.weight = s.reps = s.duration_seconds = s.distance_m = s.rir = s.rpe = None
    _commit(db, user, we.session)
    return _get_workout_exercise(db, user, we.id)


def delete_workout_exercise(db: Session, user: User, workout_exercise_id: int) -> None:
    we = _get_workout_exercise(db, user, workout_exercise_id)
    session = we.session
    session.exercises.remove(we)
    _renumber(_ordered(session.exercises))
    _commit(db, user, session)


# ---------- sets ----------


_COPIED_FIELDS = ("weight", "weight_unit", "reps", "duration_seconds", "distance_m")


def add_set(db: Session, user: User, workout_exercise_id: int, data: SetCreate) -> WorkoutSet:
    we = _get_workout_exercise(db, user, workout_exercise_id)
    existing = _ordered_sets(we.sets)
    values = data.model_dump(exclude_unset=True)

    source: WorkoutSet | PreviousSet | None = None
    last = existing[-1] if existing else None
    if last is not None and (last.weight is not None or last.reps is not None or last.duration_seconds is not None):
        source = last
    else:
        previous = _previous_for(db, user, we)
        if previous and previous.sets:
            source = previous.sets[min(len(existing), len(previous.sets) - 1)]
    if source is not None:
        for field in _COPIED_FIELDS:
            if field not in values:
                values[field] = getattr(source, field)

    if values.get("weight_unit") is None:
        values["weight_unit"] = profile_unit(user)
    values["set_type"] = values.get("set_type") or SetType.WORKING
    completed = values.pop("is_completed", False)
    new_set = WorkoutSet(position=len(existing), is_completed=completed, completed_at=_now() if completed else None)
    for field, value in values.items():
        setattr(new_set, field, value)
    we.sets.append(new_set)
    _commit(db, user, we.session)
    db.refresh(new_set)  # numeric values as stored (e.g. 185 -> 185.00)
    return new_set


def update_set(db: Session, user: User, set_id: int, data: SetUpdate) -> WorkoutSet:
    s = _get_set(db, user, set_id)
    changes = data.model_dump(exclude_unset=True)
    if "set_type" in changes and changes["set_type"] is None:
        del changes["set_type"]
    completed = changes.pop("is_completed", None)
    for field, value in changes.items():
        setattr(s, field, value)
    if s.weight is not None and s.weight_unit is None:
        if "weight_unit" in changes:
            raise UnprocessableError("weight_unit is required when a weight is set")
        s.weight_unit = profile_unit(user)
    if completed is not None and completed != s.is_completed:
        s.is_completed = completed
        s.completed_at = _now() if completed else None
    _commit(db, user, s.workout_exercise.session)
    db.refresh(s)
    return s


def delete_set(db: Session, user: User, set_id: int) -> None:
    s = _get_set(db, user, set_id)
    we = s.workout_exercise
    we.sets.remove(s)
    _renumber(_ordered_sets(we.sets))
    _commit(db, user, we.session)


# ---------- previous performance ----------


PreviousByExercise = dict[int, list[PreviousPerformance]]


def previous_performance(
    db: Session, user: User, session: WorkoutSession, exercise_ids: Sequence[int]
) -> PreviousByExercise:
    """For each exercise id, its occurrences (in order) in the most recent completed session
    started before this one that contains it, with that occurrence's completed sets."""
    earlier = workout_repository.latest_earlier_sessions(db, user.id, exercise_ids, session.started_at, session.id)
    result: PreviousByExercise = {}
    for exercise_id, prev_session in earlier.items():
        result[exercise_id] = [
            PreviousPerformance(
                session_id=prev_session.id,
                session_name=prev_session.name,
                date=prev_session.started_at,
                sets=[
                    PreviousSet.model_validate(s, from_attributes=True)
                    for s in _ordered_sets(occurrence.sets)
                    if s.is_completed
                ],
            )
            for occurrence in _ordered(prev_session.exercises)
            if occurrence.exercise_id == exercise_id
        ]
    return result


def _pick(previous: PreviousByExercise, exercise_id: int, occurrence: int) -> PreviousPerformance | None:
    """The nth occurrence of an exercise is matched with the nth occurrence in the previous
    session, or with its last occurrence when this workout repeats the exercise more often."""
    found = previous.get(exercise_id)
    return found[min(occurrence, len(found) - 1)] if found else None


def _occurrence(we: WorkoutExercise) -> int:
    return [e.id for e in _ordered(we.session.exercises) if e.exercise_id == we.exercise_id].index(we.id)


def _previous_for(db: Session, user: User, we: WorkoutExercise) -> PreviousPerformance | None:
    return _pick(previous_performance(db, user, we.session, [we.exercise_id]), we.exercise_id, _occurrence(we))


# ---------- response shaping ----------


def _exercise_read(we: WorkoutExercise, previous: PreviousPerformance | None) -> WorkoutExerciseRead:
    return WorkoutExerciseRead(
        id=we.id,
        exercise_id=we.exercise_id,
        exercise_name=we.exercise.name,
        tracking_method=we.exercise.tracking_method,
        template_exercise_id=we.template_exercise_id,
        position=we.position,
        target_sets=we.target_sets,
        rep_min=we.rep_min,
        rep_max=we.rep_max,
        rest_seconds=we.rest_seconds,
        superset_group=we.superset_group,
        notes=we.notes,
        sets=[WorkoutSetRead.model_validate(s) for s in _ordered_sets(we.sets)],
        previous=previous,
    )


def _summary_fields(user: User, session: WorkoutSession) -> dict:
    exercises = _ordered(session.exercises)
    unit = profile_unit(user)
    paused = session.status == WorkoutStatus.PAUSED
    all_sets = [s for we in exercises for s in we.sets]
    return {
        "id": session.id,
        "client_id": session.client_id,
        "template_id": session.template_id,
        "program_version_id": session.program_version_id,
        "name": session.name,
        "status": session.status,
        "started_at": session.started_at,
        "ended_at": None if paused else session.ended_at,
        "paused_at": session.ended_at if paused else None,
        "paused_seconds": session.paused_seconds,
        "duration_seconds": session.duration_seconds,
        "notes": session.notes,
        "exercise_names": [we.exercise.name for we in exercises],
        "completed_sets": sum(1 for s in all_sets if s.is_completed),
        "volume": sets_volume(all_sets, unit),
        "volume_unit": unit,
    }


def to_summary(user: User, session: WorkoutSession) -> WorkoutSummary:
    return WorkoutSummary(**_summary_fields(user, session))


def to_detail(db: Session, user: User, session: WorkoutSession, *, with_previous: bool = True) -> WorkoutDetail:
    exercises = _ordered(session.exercises)
    previous = previous_performance(db, user, session, [we.exercise_id for we in exercises]) if with_previous else {}
    seen: dict[int, int] = defaultdict(int)
    reads = []
    for we in exercises:
        reads.append(_exercise_read(we, _pick(previous, we.exercise_id, seen[we.exercise_id])))
        seen[we.exercise_id] += 1
    return WorkoutDetail(
        **_summary_fields(user, session),
        created_at=session.created_at,
        updated_at=session.updated_at,
        default_rest_seconds=_default_rest(user),
        exercises=reads,
    )


def workout_exercise_read(db: Session, user: User, we: WorkoutExercise) -> WorkoutExerciseRead:
    return _exercise_read(we, _previous_for(db, user, we))


# ---------- exercise history and export ----------


def exercise_history(
    db: Session, user: User, exercise_id: int, *, limit: int, offset: int
) -> tuple[list[ExerciseHistoryEntry], int]:
    exercise_service.get_visible_exercise(db, user, exercise_id)
    sessions, total = workout_repository.exercise_history(db, user.id, exercise_id, limit=limit, offset=offset)
    unit = profile_unit(user)
    entries = []
    for session in sessions:
        sets = [
            s
            for we in _ordered(session.exercises)
            if we.exercise_id == exercise_id
            for s in _ordered_sets(we.sets)
            if s.is_completed
        ]
        entries.append(
            ExerciseHistoryEntry(
                session_id=session.id,
                session_name=session.name,
                date=session.started_at,
                sets=[WorkoutSetRead.model_validate(s) for s in sets],
                volume=sets_volume(sets, unit),
                volume_unit=unit,
            )
        )
    return entries, total


def export_json(db: Session, user: User) -> list[WorkoutDetail]:
    return [to_detail(db, user, s, with_previous=False) for s in workout_repository.completed_sessions(db, user.id)]


def _plain(value: object) -> str:
    if value is None:
        return ""
    if isinstance(value, Decimal):
        return format(value.normalize(), "f")
    return str(value)


def export_csv(db: Session, user: User) -> str:
    """One row per completed set of every completed workout, oldest first."""
    buffer = io.StringIO()
    writer = csv.writer(buffer, lineterminator="\n")
    writer.writerow(CSV_COLUMNS)
    for session in workout_repository.completed_sessions(db, user.id):
        for we in _ordered(session.exercises):
            for s in _ordered_sets(we.sets):
                if not s.is_completed:
                    continue
                writer.writerow(
                    [
                        session.started_at.isoformat(),
                        session.name,
                        we.exercise.name,
                        s.position + 1,
                        s.set_type.value,
                        _plain(s.weight),
                        _plain(s.weight_unit.value if s.weight_unit and s.weight is not None else None),
                        _plain(s.reps),
                        _plain(s.rir),
                        _plain(s.rpe),
                        _plain(s.notes),
                    ]
                )
    return buffer.getvalue()
