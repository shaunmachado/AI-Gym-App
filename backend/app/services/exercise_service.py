"""Exercise library: lookups used by the exercise API and by other features (programs, workouts)."""

from sqlalchemy.orm import Session

from app.models import Exercise, User
from app.models.enums import MuscleRole
from app.repositories import exercise_repository
from app.schemas.exercise import ExerciseMuscleRead, ExerciseRead, ExerciseSummary
from app.utils.errors import NotFoundError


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


def to_read(exercise: Exercise) -> ExerciseRead:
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
        alternatives=[to_summary(alt) for alt in sorted(exercise.alternatives, key=lambda e: e.name)],
    )
