"""Queries for the exercise library. A user sees global exercises plus their own custom ones."""

from sqlalchemy import ColumnElement, Select, and_, exists, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.models import Exercise, ExerciseMuscle, ExercisePreference, MuscleGroup
from app.models.enums import ExerciseCategory, Mechanics, MovementPattern, MuscleRole


def visible_to(user_id: int) -> ColumnElement[bool]:
    return or_(Exercise.owner_user_id.is_(None), Exercise.owner_user_id == user_id)


def _with_details(stmt: Select) -> Select:
    return stmt.options(
        selectinload(Exercise.muscles).selectinload(ExerciseMuscle.muscle_group),
        selectinload(Exercise.alternatives).selectinload(Exercise.muscles).selectinload(ExerciseMuscle.muscle_group),
    )


def get_visible(db: Session, user_id: int, exercise_id: int) -> Exercise | None:
    stmt = _with_details(select(Exercise).where(Exercise.id == exercise_id, visible_to(user_id)))
    return db.scalar(stmt)


def search(
    db: Session,
    user_id: int,
    *,
    query: str | None = None,
    muscle: str | None = None,
    muscle_role: MuscleRole | None = None,
    category: ExerciseCategory | None = None,
    movement_pattern: MovementPattern | None = None,
    mechanics: Mechanics | None = None,
    equipment: str | None = None,
    custom_only: bool = False,
    include_archived: bool = False,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[Exercise], int]:
    conditions: list[ColumnElement[bool]] = [visible_to(user_id)]
    if custom_only:
        conditions.append(Exercise.owner_user_id == user_id)
    if not include_archived:
        conditions.append(Exercise.is_archived.is_(False))
    if query:
        conditions.append(func.lower(Exercise.name).contains(query.strip().lower(), autoescape=True))
    if category:
        conditions.append(Exercise.category == category)
    if movement_pattern:
        conditions.append(Exercise.movement_pattern == movement_pattern)
    if mechanics:
        conditions.append(Exercise.mechanics == mechanics)
    if equipment:
        conditions.append(Exercise.equipment.contains([equipment]))
    if muscle:
        muscle_match = and_(
            ExerciseMuscle.exercise_id == Exercise.id,
            ExerciseMuscle.muscle_group_id == MuscleGroup.id,
            MuscleGroup.slug == muscle,
        )
        if muscle_role:
            muscle_match = and_(muscle_match, ExerciseMuscle.role == muscle_role)
        conditions.append(exists().where(muscle_match))

    total = db.scalar(select(func.count()).select_from(Exercise).where(*conditions)) or 0
    stmt = _with_details(
        select(Exercise).where(*conditions).order_by(Exercise.name, Exercise.id).limit(limit).offset(offset)
    )
    return list(db.scalars(stmt)), total


def list_muscle_groups(db: Session) -> list[MuscleGroup]:
    return list(db.scalars(select(MuscleGroup).order_by(MuscleGroup.region, MuscleGroup.name)))


def muscle_groups_by_slug(db: Session, slugs: set[str]) -> dict[str, MuscleGroup]:
    if not slugs:
        return {}
    return {m.slug: m for m in db.scalars(select(MuscleGroup).where(MuscleGroup.slug.in_(slugs)))}


def list_visible_by_ids(db: Session, user_id: int, ids: set[int]) -> list[Exercise]:
    if not ids:
        return []
    return list(db.scalars(select(Exercise).where(Exercise.id.in_(ids), visible_to(user_id))))


def slug_in_use(db: Session, user_id: int, slug: str, *, exclude_id: int | None = None) -> bool:
    """True if a global exercise or one of the user's own (archived included) already has this slug."""
    conditions: list[ColumnElement[bool]] = [Exercise.slug == slug, visible_to(user_id)]
    if exclude_id is not None:
        conditions.append(Exercise.id != exclude_id)
    return db.scalar(select(exists().where(*conditions))) or False


def get_preference(db: Session, user_id: int, exercise_id: int) -> ExercisePreference | None:
    return db.scalar(
        select(ExercisePreference).where(
            ExercisePreference.user_id == user_id, ExercisePreference.exercise_id == exercise_id
        )
    )


def list_preferences(db: Session, user_id: int) -> list[ExercisePreference]:
    stmt = (
        select(ExercisePreference)
        .join(ExercisePreference.exercise)
        .where(ExercisePreference.user_id == user_id)
        .options(selectinload(ExercisePreference.exercise))
        .order_by(Exercise.name, Exercise.id)
    )
    return list(db.scalars(stmt))
