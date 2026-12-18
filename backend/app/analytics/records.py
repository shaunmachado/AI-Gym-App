"""Personal records.

Record types, per exercise:
* `max_weight`: heaviest set (value in the set's unit);
* `estimated_1rm`: best Epley estimate (value in the set's unit; only for `weight_reps`
  exercises and sets of 1-12 reps, see strength.py);
* `max_set_volume`: best weight x reps in one set (value in the set's unit);
* `max_reps_at_weight`: a set with more reps than ever done at that weight or heavier
  (value = reps; the weight is the set's). For `reps_only` exercises the weight is 0, so
  this becomes "most reps".

A session's sets are compared with the user's earlier stored records for the same exercise
(records achieved before the session started). Values from different units are compared in kg.
Assisted-bodyweight and timed exercises have no records (more assistance is easier, and
duration records are out of scope).

`update_personal_records` is idempotent: it makes the stored records for a session match
what the session achieved and returns them, so calling it twice creates no duplicates.
It flushes but does not commit; the caller owns the transaction.
"""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.analytics.data import WorkSet, load_sets
from app.analytics.strength import WEIGHT_BASED_METHODS, estimate_1rm
from app.analytics.volume import set_volume
from app.models import PersonalRecord, WorkoutExercise, WorkoutSession, WorkoutSet
from app.models.enums import RecordType, TrackingMethod, WeightUnit, WorkoutStatus
from app.utils.units import round_weight, to_kg

SCALAR_TYPES = (RecordType.MAX_WEIGHT, RecordType.ESTIMATED_1RM, RecordType.MAX_SET_VOLUME)


@dataclass(frozen=True)
class EarlierRecord:
    record_type: RecordType
    value: Decimal
    weight_unit: WeightUnit | None
    set_weight: Decimal | None  # the weight of the record's set (used by max_reps_at_weight)


@dataclass(frozen=True)
class RecordCandidate:
    record_type: RecordType
    exercise_id: int
    set_id: int
    value: Decimal  # rounded to 2 places, in `weight_unit` (reps for max_reps_at_weight)
    weight_unit: WeightUnit | None


def _scalar_value(record_type: RecordType, s: WorkSet) -> Decimal | None:
    """The set's value for a scalar record type, rounded as stored, in the set's own unit."""
    if s.tracking_method not in WEIGHT_BASED_METHODS or s.raw_weight is None or s.raw_weight <= 0:
        return None
    if s.reps is None or s.reps < 1:
        return None
    if record_type == RecordType.MAX_WEIGHT:
        return round_weight(s.raw_weight)
    if record_type == RecordType.MAX_SET_VOLUME:
        return round_weight(set_volume(s.raw_weight, s.reps))
    estimate = estimate_1rm(s.raw_weight, s.reps, s.tracking_method)
    return round_weight(estimate.value) if estimate.value is not None else None


def _rep_point(weight: Decimal | None, unit: WeightUnit | None, reps: int) -> tuple[Decimal, int]:
    return (to_kg(weight, unit) if weight is not None and unit is not None else Decimal(0), reps)


def _rep_eligible(s: WorkSet) -> bool:
    if s.reps is None or s.reps < 1:
        return False
    if s.tracking_method == TrackingMethod.REPS_ONLY:
        return True
    return s.tracking_method in WEIGHT_BASED_METHODS and s.raw_weight is not None and s.raw_weight > 0


def find_session_records(sets: Sequence[WorkSet], earlier: Sequence[EarlierRecord]) -> list[RecordCandidate]:
    """Pure record detection for one exercise's counted sets in one session."""
    if not sets:
        return []
    exercise_id = sets[0].exercise_id
    ordered = sorted(sets, key=lambda s: (s.exercise_position, s.position, s.set_id))
    found: list[RecordCandidate] = []

    for record_type in SCALAR_TYPES:
        previous = [to_kg(r.value, r.weight_unit or WeightUnit.KG) for r in earlier if r.record_type == record_type]
        best_kg = max(previous) if previous else None
        best: tuple[Decimal, WorkSet, Decimal] | None = None
        for s in ordered:
            value = _scalar_value(record_type, s)
            if value is None or s.raw_unit is None:
                continue
            kg = to_kg(value, s.raw_unit)
            if best is None or kg > best[0]:  # first set wins ties
                best = (kg, s, value)
        if best is not None and (best_kg is None or best[0] > best_kg):
            found.append(RecordCandidate(record_type, exercise_id, best[1].set_id, best[2], best[1].raw_unit))

    # max_reps_at_weight: the set is not matched or beaten (same or more reps at the same or a
    # heavier weight) by an earlier record or by another set of this session.
    history = [
        _rep_point(r.set_weight, r.weight_unit, int(r.value))
        for r in earlier
        if r.record_type == RecordType.MAX_REPS_AT_WEIGHT
    ]
    eligible = [s for s in ordered if _rep_eligible(s)]
    points = [_rep_point(s.raw_weight, s.raw_unit, s.reps or 0) for s in eligible]
    for index, (s, (kg, reps)) in enumerate(zip(eligible, points, strict=True)):
        if any(h_kg >= kg and h_reps >= reps for h_kg, h_reps in history):
            continue
        beaten_in_session = any(
            o_kg >= kg and o_reps >= reps and (o_kg > kg or o_reps > reps or other < index)
            for other, (o_kg, o_reps) in enumerate(points)
            if other != index
        )
        if not beaten_in_session:
            found.append(
                RecordCandidate(RecordType.MAX_REPS_AT_WEIGHT, exercise_id, s.set_id, Decimal(reps), s.raw_unit)
            )
    return found


def _session_record_query(session_id: int):
    return (
        select(PersonalRecord)
        .join(WorkoutSet, PersonalRecord.workout_set_id == WorkoutSet.id)
        .join(WorkoutExercise, WorkoutSet.workout_exercise_id == WorkoutExercise.id)
        .where(WorkoutExercise.session_id == session_id)
    )


def _earlier_records(
    db: Session, user_id: int, exercise_id: int, session_id: int, before: datetime
) -> list[EarlierRecord]:
    rows = db.execute(
        select(PersonalRecord, WorkoutSet.weight)
        .join(WorkoutSet, PersonalRecord.workout_set_id == WorkoutSet.id)
        .join(WorkoutExercise, WorkoutSet.workout_exercise_id == WorkoutExercise.id)
        .where(
            PersonalRecord.user_id == user_id,
            PersonalRecord.exercise_id == exercise_id,
            WorkoutExercise.session_id != session_id,
            PersonalRecord.achieved_at < before,
        )
    )
    return [EarlierRecord(pr.record_type, pr.value, pr.weight_unit, weight) for pr, weight in rows]


def update_personal_records(db: Session, session: WorkoutSession) -> list[PersonalRecord]:
    """Store the personal records achieved in `session` and return them (oldest exercise first).

    Safe to call more than once: existing records for the session are kept, missing ones are
    added and ones that no longer apply (after an edit) are removed.
    """
    existing = {(pr.record_type, pr.workout_set_id): pr for pr in db.scalars(_session_record_query(session.id))}
    desired: list[RecordCandidate] = []
    if session.status == WorkoutStatus.COMPLETED:
        by_exercise: dict[int, list[WorkSet]] = defaultdict(list)
        for s in load_sets(db, session.user_id, WeightUnit.KG, session_id=session.id):
            by_exercise[s.exercise_id].append(s)
        for exercise_id, sets in by_exercise.items():
            earlier = _earlier_records(db, session.user_id, exercise_id, session.id, session.started_at)
            desired.extend(find_session_records(sets, earlier))

    kept: list[PersonalRecord] = []
    for candidate in desired:
        record = existing.pop((candidate.record_type, candidate.set_id), None)
        if record is None:
            record = PersonalRecord(
                user_id=session.user_id,
                exercise_id=candidate.exercise_id,
                workout_set_id=candidate.set_id,
                record_type=candidate.record_type,
            )
            db.add(record)
        record.value = candidate.value
        record.weight_unit = candidate.weight_unit
        record.achieved_at = session.started_at
        kept.append(record)
    for stale in existing.values():
        db.delete(stale)
    db.flush()
    return kept


def rebuild_personal_records(db: Session, user_id: int) -> int:
    """Recompute all of a user's records from their history, oldest session first.

    Use after a past workout is edited or deleted. Returns the number of records stored.
    Flushes but does not commit.
    """
    db.execute(delete(PersonalRecord).where(PersonalRecord.user_id == user_id))
    db.flush()
    sessions = db.scalars(
        select(WorkoutSession)
        .where(WorkoutSession.user_id == user_id, WorkoutSession.status == WorkoutStatus.COMPLETED)
        .order_by(WorkoutSession.started_at, WorkoutSession.id)
    )
    return sum(len(update_personal_records(db, session)) for session in list(sessions))
