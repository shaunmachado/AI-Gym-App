"""Program builder: workout programs, their versions, templates (training days) and planned exercises.

Versioning rule
---------------
A program's structure (its templates and their planned exercises) lives in
`ProgramVersion` rows; the current version is the one with the highest
`version_number`.

Every change to a program's templates or their exercises (add, edit, reorder,
duplicate or delete a day; add, edit, reorder or remove an exercise) is a
structural change and goes through `_writable_version`:

* If no workout session has used the current version yet (no session has
  `program_version_id` equal to it and no session's `template_id` points at one
  of its templates), the version is edited in place.
* If it has been used, the version is frozen: it is first copied to a new
  version (templates and template exercises included) and the change is applied
  to the copy. Sessions keep pointing at the old version and old templates, and
  they snapshot their targets anyway, so completed workouts never change.

Only templates of a program's current version can be edited; older versions are
history. Program metadata (name, description, schedule type, active, archived)
lives on the program itself and is edited in place. Standalone templates (not in
a program) have no versions and are edited in place.

Because a change may move a template to a new version, template ids (and
template-exercise ids) can change after an edit; every mutation returns the
template or program as it is now, and clients should use the returned ids.
"""

from dataclasses import dataclass, field
from datetime import UTC, date, datetime

from sqlalchemy.orm import Session

from app.models import ProgramVersion, TemplateExercise, User, WorkoutProgram, WorkoutTemplate
from app.models.enums import ScheduleType
from app.repositories import program_repository
from app.schemas.program import (
    NextWorkoutRead,
    ProgramCreate,
    ProgramRead,
    ProgramSummary,
    ProgramUpdate,
    ProgramVersionDetail,
    ProgramVersionRead,
    TemplateCreate,
    TemplateDayCreate,
    TemplateExerciseCreate,
    TemplateExerciseRead,
    TemplateExerciseUpdate,
    TemplateRead,
    TemplateUpdate,
)
from app.services import exercise_service
from app.utils.errors import ConflictError, NotFoundError, UnprocessableError

DEFAULT_SETS = 3
DEFAULT_REP_MIN = 8
DEFAULT_REP_MAX = 12
DEFAULT_REST_SECONDS = 90
NAME_MAX = 120


# ---------------------------------------------------------------- read models


def current_version(program: WorkoutProgram) -> ProgramVersion:
    return max(program.versions, key=lambda v: v.version_number)


def to_template_read(template: WorkoutTemplate) -> TemplateRead:
    version = template.program_version
    program = version.program if version is not None else None
    return TemplateRead(
        id=template.id,
        name=template.name,
        program_id=program.id if program else None,
        program_name=program.name if program else None,
        program_version_id=template.program_version_id,
        day_of_week=template.day_of_week,
        position=template.position,
        notes=template.notes,
        exercises=[
            TemplateExerciseRead(
                id=te.id,
                exercise_id=te.exercise_id,
                exercise_name=te.exercise.name,
                position=te.position,
                target_sets=te.target_sets,
                rep_min=te.rep_min,
                rep_max=te.rep_max,
                rest_seconds=te.rest_seconds,
                superset_group=te.superset_group,
                notes=te.notes,
            )
            for te in sorted(template.exercises, key=lambda te: te.position)
        ],
    )


def to_program_summary(program: WorkoutProgram) -> ProgramSummary:
    version = current_version(program)
    return ProgramSummary(
        id=program.id,
        name=program.name,
        description=program.description,
        schedule_type=program.schedule_type,
        is_active=program.is_active,
        archived_at=program.archived_at,
        created_at=program.created_at,
        updated_at=program.updated_at,
        current_version_number=version.version_number,
        template_count=len(version.templates),
    )


def to_program_read(program: WorkoutProgram) -> ProgramRead:
    version = current_version(program)
    return ProgramRead(
        **to_program_summary(program).model_dump(),
        current_version=ProgramVersionDetail(
            id=version.id,
            version_number=version.version_number,
            change_summary=version.change_summary,
            created_at=version.created_at,
            templates=[to_template_read(t) for t in sorted(version.templates, key=lambda t: t.position)],
        ),
    )


# ---------------------------------------------------------------- helpers


def _commit(db: Session) -> None:
    db.commit()
    db.expire_all()  # collections and positions are reloaded fresh by the caller


def _renumber(items: list) -> None:
    for index, item in enumerate(items):
        item.position = index


def _copy_name(name: str) -> str:
    suffix = " (copy)"
    return name[: NAME_MAX - len(suffix)] + suffix


def _first(*values: int | None) -> int | None:
    return next((v for v in values if v is not None), None)


@dataclass
class _Writable:
    """The version to change plus maps from the ids the client sent to the objects to change."""

    version: ProgramVersion | None  # None for a standalone template
    templates: dict[int, WorkoutTemplate] = field(default_factory=dict)
    exercises: dict[int, TemplateExercise] = field(default_factory=dict)


def _clone_exercise(te: TemplateExercise) -> TemplateExercise:
    return TemplateExercise(
        exercise_id=te.exercise_id,
        position=te.position,
        target_sets=te.target_sets,
        rep_min=te.rep_min,
        rep_max=te.rep_max,
        rest_seconds=te.rest_seconds,
        superset_group=te.superset_group,
        notes=te.notes,
    )


def _clone_template(
    template: WorkoutTemplate, *, name: str | None = None
) -> tuple[WorkoutTemplate, dict[int, TemplateExercise]]:
    clone = WorkoutTemplate(
        user_id=template.user_id,
        name=name or template.name,
        position=template.position,
        day_of_week=template.day_of_week,
        notes=template.notes,
    )
    exercise_map: dict[int, TemplateExercise] = {}
    for te in sorted(template.exercises, key=lambda te: te.position):
        copy = _clone_exercise(te)
        clone.exercises.append(copy)
        exercise_map[te.id] = copy
    return clone, exercise_map


def _writable_version(db: Session, program: WorkoutProgram, summary: str) -> _Writable:
    """Return the version a structural change should be applied to (see the module docstring)."""
    version = current_version(program)
    if not program_repository.version_is_used(db, version.id):
        return _Writable(
            version=version,
            templates={t.id: t for t in version.templates},
            exercises={te.id: te for t in version.templates for te in t.exercises},
        )
    new_version = ProgramVersion(version_number=version.version_number + 1, change_summary=summary)
    program.versions.append(new_version)
    writable = _Writable(version=new_version)
    for template in sorted(version.templates, key=lambda t: t.position):
        clone, exercise_map = _clone_template(template)
        new_version.templates.append(clone)
        writable.templates[template.id] = clone
        writable.exercises.update(exercise_map)
    db.flush()
    return writable


def _get_template(db: Session, user: User, template_id: int) -> WorkoutTemplate:
    template = program_repository.get_template(db, user.id, template_id)
    if template is None:
        raise NotFoundError("Template not found")
    return template


def _writable_template(db: Session, user: User, template_id: int, summary: str) -> tuple[WorkoutTemplate, _Writable]:
    """Load an owned template and return the object to change (a copy if its version is frozen)."""
    template = _get_template(db, user, template_id)
    if template.program_version is None:
        return template, _Writable(version=None, exercises={te.id: te for te in template.exercises})
    program = template.program_version.program
    if template.program_version_id != current_version(program).id:
        raise ConflictError("This day belongs to an older version of the program; edit the current version instead")
    writable = _writable_version(db, program, summary.format(name=template.name))
    return writable.templates[template.id], writable


def _resolve_targets(db: Session, user: User, data: TemplateExerciseCreate) -> dict[str, int | None]:
    """Targets left out fall back to the exercise preference, then the user's preferences, then defaults."""
    pref = program_repository.get_exercise_preference(db, user.id, data.exercise_id)
    general = user.preferences
    pref_min, pref_max = (pref.rep_min, pref.rep_max) if pref else (None, None)
    gen_min, gen_max = (general.preferred_rep_min, general.preferred_rep_max) if general else (None, None)

    rep_min = _first(data.rep_min, pref_min, gen_min, DEFAULT_REP_MIN)
    rep_max = _first(data.rep_max, pref_max, gen_max, DEFAULT_REP_MAX)
    if rep_min is not None and rep_max is not None and rep_min > rep_max:
        # Only one end was given explicitly (the schema rejects an inverted explicit pair).
        if data.rep_min is not None:
            rep_max = rep_min
        else:
            rep_min = rep_max
    return {
        "target_sets": _first(
            data.target_sets,
            pref.target_sets if pref else None,
            general.preferred_sets_per_exercise if general else None,
            DEFAULT_SETS,
        ),
        "rep_min": rep_min,
        "rep_max": rep_max,
        "rest_seconds": _first(
            data.rest_seconds,
            pref.rest_seconds if pref else None,
            general.default_rest_seconds if general else None,
            DEFAULT_REST_SECONDS,
        ),
    }


def _new_template_exercise(db: Session, user: User, data: TemplateExerciseCreate, position: int) -> TemplateExercise:
    exercise = exercise_service.get_visible_exercise(db, user, data.exercise_id)
    if exercise.is_archived:
        raise UnprocessableError("Archived exercises cannot be added to a template")
    return TemplateExercise(
        exercise_id=exercise.id,
        position=position,
        superset_group=data.superset_group,
        notes=data.notes,
        **_resolve_targets(db, user, data),
    )


def _new_template(db: Session, user: User, data: TemplateDayCreate, position: int) -> WorkoutTemplate:
    template = WorkoutTemplate(
        user_id=user.id, name=data.name, position=position, day_of_week=data.day_of_week, notes=data.notes
    )
    for index, exercise_data in enumerate(data.exercises):
        template.exercises.append(_new_template_exercise(db, user, exercise_data, index))
    return template


# ---------------------------------------------------------------- programs


def get_program(db: Session, user: User, program_id: int) -> WorkoutProgram:
    program = program_repository.get_program(db, user.id, program_id)
    if program is None:
        raise NotFoundError("Program not found")
    return program


def list_programs(db: Session, user: User, *, include_archived: bool = False) -> list[WorkoutProgram]:
    return list(program_repository.list_programs(db, user.id, include_archived=include_archived))


def create_program(db: Session, user: User, data: ProgramCreate) -> WorkoutProgram:
    program = WorkoutProgram(
        user_id=user.id, name=data.name, description=data.description, schedule_type=data.schedule_type
    )
    version = ProgramVersion(version_number=1, change_summary="Created")
    program.versions.append(version)
    for index, day in enumerate(data.templates):
        version.templates.append(_new_template(db, user, day, index))
    db.add(program)
    _commit(db)
    return get_program(db, user, program.id)


def update_program(db: Session, user: User, program_id: int, changes: ProgramUpdate) -> WorkoutProgram:
    """Edit program metadata in place (not versioned: it does not change the training structure)."""
    program = get_program(db, user, program_id)
    data = changes.model_dump(exclude_unset=True)
    for required in ("name", "schedule_type"):
        if required in data and data[required] is None:
            raise UnprocessableError(f"{required} cannot be empty")
    for key, value in data.items():
        setattr(program, key, value)
    _commit(db)
    return get_program(db, user, program_id)


def archive_program(db: Session, user: User, program_id: int) -> None:
    """Archive instead of delete, so the history of sessions that followed it stays intact."""
    program = get_program(db, user, program_id)
    if program.archived_at is None:
        program.archived_at = datetime.now(UTC)
    program.is_active = False
    _commit(db)


def restore_program(db: Session, user: User, program_id: int) -> WorkoutProgram:
    program = get_program(db, user, program_id)
    program.archived_at = None
    _commit(db)
    return get_program(db, user, program_id)


def activate_program(db: Session, user: User, program_id: int) -> WorkoutProgram:
    """Make this the user's only active program (others are deactivated in the same transaction)."""
    program = get_program(db, user, program_id)
    if program.archived_at is not None:
        raise ConflictError("Restore the program before activating it")
    if not program.is_active:
        program_repository.deactivate_programs(db, user.id)
        db.flush()
        program.is_active = True
    _commit(db)
    return get_program(db, user, program_id)


def duplicate_program(db: Session, user: User, program_id: int) -> WorkoutProgram:
    """Deep copy the current version into a new, inactive program at version 1."""
    source = get_program(db, user, program_id)
    source_version = current_version(source)
    program = WorkoutProgram(
        user_id=user.id,
        name=_copy_name(source.name),
        description=source.description,
        schedule_type=source.schedule_type,
    )
    version = ProgramVersion(
        version_number=1, change_summary=f"Copied from {source.name} (version {source_version.version_number})"
    )
    program.versions.append(version)
    for template in sorted(source_version.templates, key=lambda t: t.position):
        version.templates.append(_clone_template(template)[0])
    db.add(program)
    _commit(db)
    return get_program(db, user, program.id)


def list_versions(db: Session, user: User, program_id: int) -> list[ProgramVersionRead]:
    program = get_program(db, user, program_id)
    current = current_version(program)
    used = program_repository.used_version_ids(db, [v.id for v in program.versions])
    return [
        ProgramVersionRead(
            id=v.id,
            version_number=v.version_number,
            change_summary=v.change_summary,
            created_at=v.created_at,
            template_count=len(v.templates),
            is_current=v.id == current.id,
            is_used=v.id in used,
        )
        for v in sorted(program.versions, key=lambda v: v.version_number, reverse=True)
    ]


# ---------------------------------------------------------------- templates


def get_template(db: Session, user: User, template_id: int) -> WorkoutTemplate:
    return _get_template(db, user, template_id)


def list_templates(db: Session, user: User, program_id: int | None = None) -> list[WorkoutTemplate]:
    """Templates of the active program's current version plus standalone templates,
    or, with `program_id`, only that program's current version."""
    if program_id is not None:
        program = get_program(db, user, program_id)
        return list(
            program_repository.list_templates(
                db, user.id, version_id=current_version(program).id, include_standalone=False
            )
        )
    active = program_repository.get_active_program(db, user.id)
    version_id = current_version(active).id if active else None
    return list(program_repository.list_templates(db, user.id, version_id=version_id, include_standalone=True))


def create_template(db: Session, user: User, data: TemplateCreate) -> WorkoutTemplate:
    if data.program_id is None:
        template = _new_template(db, user, data, 0)
        db.add(template)
        _commit(db)
        return get_template(db, user, template.id)
    program = get_program(db, user, data.program_id)
    writable = _writable_version(db, program, f"Added {data.name}")
    template = _new_template(db, user, data, len(writable.version.templates))
    writable.version.templates.append(template)
    _commit(db)
    return get_template(db, user, template.id)


def update_template(db: Session, user: User, template_id: int, changes: TemplateUpdate) -> WorkoutTemplate:
    data = changes.model_dump(exclude_unset=True)
    if "name" in data and data["name"] is None:
        raise UnprocessableError("name cannot be empty")
    template, writable = _writable_template(db, user, template_id, "Edited {name}")
    position = data.pop("position", None)
    for key, value in data.items():
        setattr(template, key, value)
    if position is not None and writable.version is not None:
        days = sorted(writable.version.templates, key=lambda t: t.position)
        days.remove(template)
        days.insert(min(position, len(days)), template)
        _renumber(days)
    _commit(db)
    return get_template(db, user, template.id)


def delete_template(db: Session, user: User, template_id: int) -> None:
    template, writable = _writable_template(db, user, template_id, "Removed {name}")
    if writable.version is None:
        db.delete(template)
    else:
        writable.version.templates.remove(template)  # delete-orphan removes the row
        _renumber(sorted(writable.version.templates, key=lambda t: t.position))
    _commit(db)


def duplicate_template(db: Session, user: User, template_id: int) -> WorkoutTemplate:
    """Copy a day. A program day's copy is inserted right after it in the same (current) version."""
    template, writable = _writable_template(db, user, template_id, "Duplicated {name}")
    clone, _ = _clone_template(template, name=_copy_name(template.name))
    if writable.version is None:
        clone.position = 0
        db.add(clone)
    else:
        days = sorted(writable.version.templates, key=lambda t: t.position)
        writable.version.templates.append(clone)
        days.insert(days.index(template) + 1, clone)
        _renumber(days)
    _commit(db)
    return get_template(db, user, clone.id)


def add_exercise(db: Session, user: User, template_id: int, data: TemplateExerciseCreate) -> WorkoutTemplate:
    exercise_service.get_visible_exercise(db, user, data.exercise_id)  # 404 before any version copy
    template, _ = _writable_template(db, user, template_id, "Added an exercise to {name}")
    template.exercises.append(_new_template_exercise(db, user, data, len(template.exercises)))
    _commit(db)
    return get_template(db, user, template.id)


def _template_exercise(template: WorkoutTemplate, writable: _Writable, template_exercise_id: int) -> TemplateExercise:
    te = writable.exercises.get(template_exercise_id)
    if te is None or te not in template.exercises:
        raise NotFoundError("Template exercise not found")
    return te


def update_exercise(
    db: Session, user: User, template_id: int, template_exercise_id: int, changes: TemplateExerciseUpdate
) -> WorkoutTemplate:
    data = changes.model_dump(exclude_unset=True)
    if "target_sets" in data and data["target_sets"] is None:
        raise UnprocessableError("target_sets cannot be empty")
    if "exercise_id" in data:
        if data["exercise_id"] is None:
            raise UnprocessableError("exercise_id cannot be empty")
        exercise_service.get_visible_exercise(db, user, data["exercise_id"])
    _require_template_exercise(db, user, template_id, template_exercise_id)
    template, writable = _writable_template(db, user, template_id, "Edited {name}")
    te = _template_exercise(template, writable, template_exercise_id)
    rep_min = data.get("rep_min", te.rep_min)
    rep_max = data.get("rep_max", te.rep_max)
    if rep_min is not None and rep_max is not None and rep_min > rep_max:
        raise UnprocessableError("rep_min must not exceed rep_max")
    for key, value in data.items():
        setattr(te, key, value)
    _commit(db)
    return get_template(db, user, template.id)


def _require_template_exercise(db: Session, user: User, template_id: int, template_exercise_id: int) -> None:
    """404 unless the exercise row belongs to the template (checked before any version copy is made)."""
    if template_exercise_id not in {te.id for te in _get_template(db, user, template_id).exercises}:
        raise NotFoundError("Template exercise not found")


def delete_exercise(db: Session, user: User, template_id: int, template_exercise_id: int) -> WorkoutTemplate:
    _require_template_exercise(db, user, template_id, template_exercise_id)
    template, writable = _writable_template(db, user, template_id, "Removed an exercise from {name}")
    te = _template_exercise(template, writable, template_exercise_id)
    template.exercises.remove(te)
    _renumber(sorted(template.exercises, key=lambda e: e.position))
    _commit(db)
    return get_template(db, user, template.id)


def reorder_exercises(db: Session, user: User, template_id: int, template_exercise_ids: list[int]) -> WorkoutTemplate:
    """Set the exercise order: the list must contain exactly the template's exercise ids, once each."""
    original = _get_template(db, user, template_id)
    current_ids = [te.id for te in original.exercises]
    if len(template_exercise_ids) != len(set(template_exercise_ids)) or set(template_exercise_ids) != set(current_ids):
        raise UnprocessableError("template_exercise_ids must list each of the template's exercises exactly once")
    if template_exercise_ids == [te.id for te in sorted(original.exercises, key=lambda e: e.position)]:
        return original  # nothing changes, so no new version
    template, writable = _writable_template(db, user, template_id, "Reordered {name}")
    for position, te_id in enumerate(template_exercise_ids):
        writable.exercises[te_id].position = position
    _commit(db)
    return get_template(db, user, template.id)


# ---------------------------------------------------------------- next workout


def next_workout(db: Session, user: User, today: date | None = None) -> NextWorkoutRead:
    """What to train next in the active program.

    Weekly: the day whose `day_of_week` is today's ISO weekday (UTC unless `today` is given), else a rest day.
    Rotating: the day after the one used in the most recent completed session of this program,
    cycling by position; the first day when nothing has been done yet.
    """
    program = program_repository.get_active_program(db, user.id)
    if program is None:
        return NextWorkoutRead(template=None, reason="no_active_program")
    days = sorted(current_version(program).templates, key=lambda t: t.position)
    if program.schedule_type == ScheduleType.WEEKLY:
        weekday = (today or datetime.now(UTC).date()).isoweekday()
        scheduled = next((t for t in days if t.day_of_week == weekday), None)
        if scheduled is None:
            return NextWorkoutRead(template=None, reason="rest_day")
        return NextWorkoutRead(template=to_template_read(scheduled), reason="scheduled_today")

    if not days:
        return NextWorkoutRead(template=None, reason="rest_day")
    last_position = _last_rotation_position(db, user, program, days)
    following = next((t for t in days if last_position is not None and t.position > last_position), days[0])
    return NextWorkoutRead(template=to_template_read(following), reason="next_in_rotation")


def _last_rotation_position(
    db: Session, user: User, program: WorkoutProgram, days: list[WorkoutTemplate]
) -> int | None:
    """Position (in the current version) of the day used in the last completed session, if known."""
    session = program_repository.last_completed_session_for_program(db, user.id, program.id)
    if session is None:
        return None
    used = program_repository.get_template_by_id(db, session.template_id) if session.template_id else None
    if used is not None and any(t.id == used.id for t in days):
        return used.position
    # The session followed an older version (or its day was deleted): match the day by name.
    name = (used.name if used is not None else session.name).casefold()
    match = next((t for t in days if t.name.casefold() == name), None)
    if match is not None:
        return match.position
    return used.position if used is not None else None
