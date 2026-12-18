"""Queries for workout programs, program versions and workout templates. No business rules here."""

from collections.abc import Sequence

from sqlalchemy import Select, exists, func, or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.models import (
    ExercisePreference,
    ProgramVersion,
    TemplateExercise,
    WorkoutProgram,
    WorkoutSession,
    WorkoutTemplate,
)
from app.models.enums import WorkoutStatus


def _template_details(stmt: Select) -> Select:
    return stmt.options(
        selectinload(WorkoutTemplate.exercises).selectinload(TemplateExercise.exercise),
        selectinload(WorkoutTemplate.program_version).selectinload(ProgramVersion.program),
    )


def _program_details(stmt: Select) -> Select:
    return stmt.options(
        selectinload(WorkoutProgram.versions)
        .selectinload(ProgramVersion.templates)
        .selectinload(WorkoutTemplate.exercises)
        .selectinload(TemplateExercise.exercise)
    )


# ---------------------------------------------------------------- programs


def get_program(db: Session, user_id: int, program_id: int) -> WorkoutProgram | None:
    stmt = select(WorkoutProgram).where(WorkoutProgram.id == program_id, WorkoutProgram.user_id == user_id)
    return db.scalar(_program_details(stmt))


def list_programs(db: Session, user_id: int, *, include_archived: bool = False) -> Sequence[WorkoutProgram]:
    stmt = select(WorkoutProgram).where(WorkoutProgram.user_id == user_id)
    if not include_archived:
        stmt = stmt.where(WorkoutProgram.archived_at.is_(None))
    stmt = stmt.order_by(WorkoutProgram.is_active.desc(), WorkoutProgram.updated_at.desc(), WorkoutProgram.id.desc())
    return db.scalars(stmt.options(selectinload(WorkoutProgram.versions).selectinload(ProgramVersion.templates))).all()


def get_active_program(db: Session, user_id: int) -> WorkoutProgram | None:
    stmt = select(WorkoutProgram).where(WorkoutProgram.user_id == user_id, WorkoutProgram.is_active.is_(True))
    return db.scalar(_program_details(stmt))


def deactivate_programs(db: Session, user_id: int) -> None:
    db.execute(
        update(WorkoutProgram)
        .where(WorkoutProgram.user_id == user_id, WorkoutProgram.is_active.is_(True))
        .values(is_active=False)
        .execution_options(synchronize_session="fetch")
    )


# ---------------------------------------------------------------- versions


def version_is_used(db: Session, version_id: int) -> bool:
    """True if any workout session followed this version or one of its templates."""
    template_ids = select(WorkoutTemplate.id).where(WorkoutTemplate.program_version_id == version_id)
    stmt = select(
        exists().where(
            or_(
                WorkoutSession.program_version_id == version_id,
                WorkoutSession.template_id.in_(template_ids),
            )
        )
    )
    return bool(db.scalar(stmt))


def used_version_ids(db: Session, version_ids: Sequence[int]) -> set[int]:
    if not version_ids:
        return set()
    by_version = select(WorkoutSession.program_version_id).where(WorkoutSession.program_version_id.in_(version_ids))
    by_template = (
        select(WorkoutTemplate.program_version_id)
        .join(WorkoutSession, WorkoutSession.template_id == WorkoutTemplate.id)
        .where(WorkoutTemplate.program_version_id.in_(version_ids))
    )
    return {vid for vid in db.scalars(by_version.union(by_template)) if vid is not None}


# ---------------------------------------------------------------- templates


def get_template(db: Session, user_id: int, template_id: int) -> WorkoutTemplate | None:
    stmt = select(WorkoutTemplate).where(WorkoutTemplate.id == template_id, WorkoutTemplate.user_id == user_id)
    return db.scalar(_template_details(stmt))


def list_templates(
    db: Session, user_id: int, *, version_id: int | None, include_standalone: bool
) -> Sequence[WorkoutTemplate]:
    """Templates of one program version (ordered by position) followed by standalone templates."""
    conditions = []
    if version_id is not None:
        conditions.append(WorkoutTemplate.program_version_id == version_id)
    if include_standalone:
        conditions.append(WorkoutTemplate.program_version_id.is_(None))
    if not conditions:
        return []
    stmt = (
        select(WorkoutTemplate)
        .where(WorkoutTemplate.user_id == user_id, or_(*conditions))
        .order_by(
            WorkoutTemplate.program_version_id.is_(None),
            WorkoutTemplate.position,
            func.lower(WorkoutTemplate.name),
            WorkoutTemplate.id,
        )
    )
    return db.scalars(_template_details(stmt)).all()


# ---------------------------------------------------------------- sessions and preferences


def last_completed_session_for_program(db: Session, user_id: int, program_id: int) -> WorkoutSession | None:
    """The user's most recent completed session that followed any version of the program."""
    version_ids = select(ProgramVersion.id).where(ProgramVersion.program_id == program_id)
    template_ids = select(WorkoutTemplate.id).where(WorkoutTemplate.program_version_id.in_(version_ids))
    stmt = (
        select(WorkoutSession)
        .where(
            WorkoutSession.user_id == user_id,
            WorkoutSession.status == WorkoutStatus.COMPLETED,
            or_(WorkoutSession.program_version_id.in_(version_ids), WorkoutSession.template_id.in_(template_ids)),
        )
        .order_by(WorkoutSession.started_at.desc(), WorkoutSession.id.desc())
        .limit(1)
    )
    return db.scalar(stmt)


def get_template_by_id(db: Session, template_id: int) -> WorkoutTemplate | None:
    return db.get(WorkoutTemplate, template_id)


def get_exercise_preference(db: Session, user_id: int, exercise_id: int) -> ExercisePreference | None:
    stmt = select(ExercisePreference).where(
        ExercisePreference.user_id == user_id, ExercisePreference.exercise_id == exercise_id
    )
    return db.scalar(stmt)
