"""Exercise library: lookups used by the exercise API and by other features (programs, workouts),
custom exercises and per-exercise preferences."""

import re

from fastapi import status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Exercise, ExerciseMuscle, ExercisePreference, User
from app.models.enums import MuscleRole
from app.repositories import exercise_repository
from app.schemas.exercise import (
    ExerciseCreate,
    ExerciseMuscleRead,
    ExercisePreferenceRead,
    ExercisePreferenceUpdate,
    ExerciseRead,
    ExerciseSummary,
    ExerciseUpdate,
)
from app.utils.errors import AppError, ConflictError, NotFoundError, UnprocessableError


class ForbiddenError(AppError):
    status_code = status.HTTP_403_FORBIDDEN
    detail = "Forbidden"


def get_visible_exercise(db: Session, user: User, exercise_id: int) -> Exercise:
    """Return an exercise the user may use (global or their own), or raise NotFoundError.

    Other features must call this before referencing an exercise id from a request.
    """
    exercise = exercise_repository.get_visible(db, user.id, exercise_id)
    if exercise is None:
        raise NotFoundError("Exercise not found")
    return exercise


def to_summary(exercise: Exercise) -> ExerciseSummary:
    return ExerciseSummary(
        id=exercise.id,
        name=exercise.name,
        category=exercise.category,
        movement_pattern=exercise.movement_pattern,
        mechanics=exercise.mechanics,
        tracking_method=exercise.tracking_method,
        is_custom=exercise.owner_user_id is not None,
        is_archived=exercise.is_archived,
        primary_muscles=[m.muscle_group.slug for m in exercise.muscles if m.role == MuscleRole.PRIMARY],
        secondary_muscles=[m.muscle_group.slug for m in exercise.muscles if m.role == MuscleRole.SECONDARY],
    )


def to_read(exercise: Exercise, viewer_id: int | None = None) -> ExerciseRead:
    """Full exercise detail. Pass `viewer_id` to hide alternatives the viewer cannot see."""
    alternatives = [alt for alt in exercise.alternatives if viewer_id is None or alt.owner_user_id in (None, viewer_id)]
    return ExerciseRead(
        **to_summary(exercise).model_dump(),
        slug=exercise.slug,
        difficulty=exercise.difficulty,
        equipment=exercise.equipment,
        instructions=exercise.instructions,
        muscles=[
            ExerciseMuscleRead(slug=m.muscle_group.slug, name=m.muscle_group.name, role=m.role)
            for m in exercise.muscles
        ],
        alternatives=[to_summary(alt) for alt in sorted(alternatives, key=lambda e: e.name)],
    )


# --- Custom exercises -------------------------------------------------------------------------


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def _slug_for(db: Session, user: User, name: str, exclude_id: int | None = None) -> str:
    slug = slugify(name)
    if not slug:
        raise UnprocessableError("Name must contain at least one letter or digit")
    if exercise_repository.slug_in_use(db, user.id, slug, exclude_id=exclude_id):
        raise ConflictError(f"An exercise named '{name}' already exists")
    return slug


def _build_muscles(db: Session, primary: list[str], secondary: list[str]) -> list[ExerciseMuscle]:
    if not primary:
        raise UnprocessableError("At least one primary muscle is required")
    if set(primary) & set(secondary):
        raise UnprocessableError("A muscle cannot be both primary and secondary")
    groups = exercise_repository.muscle_groups_by_slug(db, set(primary) | set(secondary))
    unknown = sorted((set(primary) | set(secondary)) - groups.keys())
    if unknown:
        raise UnprocessableError(f"Unknown muscle group: {', '.join(unknown)}")
    return [ExerciseMuscle(muscle_group=groups[s], role=MuscleRole.PRIMARY) for s in dict.fromkeys(primary)] + [
        ExerciseMuscle(muscle_group=groups[s], role=MuscleRole.SECONDARY) for s in dict.fromkeys(secondary)
    ]


def _set_alternatives(db: Session, user: User, exercise: Exercise, alternative_ids: list[int]) -> None:
    """Replace the exercise's alternatives.

    Links to the user's own custom exercises go both ways. Links to global exercises are stored
    only from the custom exercise, so a global exercise never lists someone's private exercise.
    """
    ids = set(alternative_ids)
    if exercise.id in ids:
        raise UnprocessableError("An exercise cannot be its own alternative")
    found = exercise_repository.list_visible_by_ids(db, user.id, ids)
    if len(found) != len(ids):
        missing = sorted(ids - {e.id for e in found})
        raise UnprocessableError(f"Alternative exercise not found: {', '.join(map(str, missing))}")

    for old in list(exercise.alternatives):
        if old.id not in ids and old.owner_user_id == user.id and exercise in old.alternatives:
            old.alternatives.remove(exercise)
    exercise.alternatives = sorted(found, key=lambda e: e.id)
    for alt in found:
        if alt.owner_user_id == user.id and exercise not in alt.alternatives:
            alt.alternatives.append(exercise)


def _commit(db: Session, exercise: Exercise) -> None:
    try:
        db.commit()
    except IntegrityError:  # a concurrent request took the same name
        db.rollback()
        raise ConflictError(f"An exercise named '{exercise.name}' already exists") from None


def create_custom_exercise(db: Session, user: User, data: ExerciseCreate) -> Exercise:
    exercise = Exercise(
        owner_user_id=user.id,
        slug=_slug_for(db, user, data.name),
        name=data.name,
        category=data.category,
        movement_pattern=data.movement_pattern,
        mechanics=data.mechanics,
        difficulty=data.difficulty,
        tracking_method=data.tracking_method,
        equipment=list(dict.fromkeys(data.equipment)),
        instructions=data.instructions or None,
        muscles=_build_muscles(db, data.primary_muscles, data.secondary_muscles),
    )
    db.add(exercise)
    db.flush()
    _set_alternatives(db, user, exercise, data.alternative_ids)
    _commit(db, exercise)
    return get_visible_exercise(db, user, exercise.id)


def get_own_custom_exercise(db: Session, user: User, exercise_id: int) -> Exercise:
    """The user's own custom exercise. Global exercises raise 403, other users' exercises 404."""
    exercise = get_visible_exercise(db, user, exercise_id)
    if exercise.owner_user_id is None:
        raise ForbiddenError("Library exercises cannot be edited. Create a custom exercise instead.")
    return exercise


def update_custom_exercise(db: Session, user: User, exercise_id: int, changes: ExerciseUpdate) -> Exercise:
    exercise = get_own_custom_exercise(db, user, exercise_id)
    data = changes.model_dump(exclude_unset=True)

    if "name" in data and data["name"] != exercise.name:
        exercise.slug = _slug_for(db, user, data["name"], exclude_id=exercise.id)
    if "primary_muscles" in data or "secondary_muscles" in data:
        current = {role: [m.muscle_group.slug for m in exercise.muscles if m.role == role] for role in MuscleRole}
        # A list in the request wins; the list kept from before drops any muscle that moved.
        primary = data.get("primary_muscles", current[MuscleRole.PRIMARY])
        secondary = data.get("secondary_muscles", current[MuscleRole.SECONDARY])
        if "primary_muscles" not in data:
            primary = [m for m in primary if m not in secondary]
        if "secondary_muscles" not in data:
            secondary = [m for m in secondary if m not in primary]
        exercise.muscles = []
        db.flush()  # delete the old links before inserting the new ones (same primary key)
        exercise.muscles = _build_muscles(db, primary, secondary)
    if "alternative_ids" in data:
        _set_alternatives(db, user, exercise, data["alternative_ids"])
    if "equipment" in data:
        exercise.equipment = list(dict.fromkeys(data["equipment"]))
    if "instructions" in data:
        exercise.instructions = data["instructions"] or None
    simple = ("name", "category", "movement_pattern", "mechanics", "difficulty", "tracking_method", "is_archived")
    for field in simple:
        if field in data:
            setattr(exercise, field, data[field])

    _commit(db, exercise)
    db.expire(exercise)
    return get_visible_exercise(db, user, exercise.id)


# --- Per-exercise preferences -----------------------------------------------------------------


def _preference_read(exercise: Exercise, pref: ExercisePreference | None) -> ExercisePreferenceRead:
    if pref is None:
        return ExercisePreferenceRead(
            exercise_id=exercise.id,
            exercise_name=exercise.name,
            status=ExercisePreferenceUpdate().status,
            target_sets=None,
            rep_min=None,
            rep_max=None,
            rest_seconds=None,
            weight_increment=None,
            weight_unit=None,
            notes=None,
            updated_at=None,
        )
    return ExercisePreferenceRead(
        exercise_id=exercise.id,
        exercise_name=exercise.name,
        status=pref.status,
        target_sets=pref.target_sets,
        rep_min=pref.rep_min,
        rep_max=pref.rep_max,
        rest_seconds=pref.rest_seconds,
        weight_increment=pref.weight_increment,
        weight_unit=pref.weight_unit,
        notes=pref.notes,
        updated_at=pref.updated_at or pref.created_at,
    )


def get_preference(db: Session, user: User, exercise_id: int) -> ExercisePreferenceRead:
    """The user's preference for an exercise, or the defaults (`updated_at` null) if none is saved."""
    exercise = get_visible_exercise(db, user, exercise_id)
    return _preference_read(exercise, exercise_repository.get_preference(db, user.id, exercise.id))


def set_preference(db: Session, user: User, exercise_id: int, data: ExercisePreferenceUpdate) -> ExercisePreferenceRead:
    exercise = get_visible_exercise(db, user, exercise_id)
    pref = exercise_repository.get_preference(db, user.id, exercise.id)
    if pref is None:
        pref = ExercisePreference(user_id=user.id, exercise_id=exercise.id)
        db.add(pref)
    for field, value in data.model_dump().items():
        setattr(pref, field, value)
    if pref.notes is not None and not pref.notes.strip():
        pref.notes = None
    db.commit()
    db.refresh(pref)
    return _preference_read(exercise, pref)


def list_preferences(db: Session, user: User) -> list[ExercisePreferenceRead]:
    return [_preference_read(p.exercise, p) for p in exercise_repository.list_preferences(db, user.id)]
