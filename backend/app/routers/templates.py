from fastapi import APIRouter, Response, status

from app.auth.dependencies import CurrentUser, DbSession
from app.schemas.program import (
    ExerciseOrderUpdate,
    TemplateCreate,
    TemplateExerciseCreate,
    TemplateExerciseUpdate,
    TemplateRead,
    TemplateUpdate,
)
from app.services import program_service

router = APIRouter(prefix="/templates", tags=["templates"])


@router.get("")
def list_templates(user: CurrentUser, db: DbSession, program_id: int | None = None) -> list[TemplateRead]:
    """The active program's current days plus standalone templates, or one program's current days."""
    return [program_service.to_template_read(t) for t in program_service.list_templates(db, user, program_id)]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_template(body: TemplateCreate, user: CurrentUser, db: DbSession) -> TemplateRead:
    return program_service.to_template_read(program_service.create_template(db, user, body))


@router.get("/{template_id}")
def get_template(template_id: int, user: CurrentUser, db: DbSession) -> TemplateRead:
    return program_service.to_template_read(program_service.get_template(db, user, template_id))


@router.patch("/{template_id}")
def update_template(template_id: int, body: TemplateUpdate, user: CurrentUser, db: DbSession) -> TemplateRead:
    return program_service.to_template_read(program_service.update_template(db, user, template_id, body))


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_template(template_id: int, user: CurrentUser, db: DbSession) -> Response:
    program_service.delete_template(db, user, template_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{template_id}/duplicate", status_code=status.HTTP_201_CREATED)
def duplicate_template(template_id: int, user: CurrentUser, db: DbSession) -> TemplateRead:
    return program_service.to_template_read(program_service.duplicate_template(db, user, template_id))


@router.post("/{template_id}/exercises", status_code=status.HTTP_201_CREATED)
def add_exercise(template_id: int, body: TemplateExerciseCreate, user: CurrentUser, db: DbSession) -> TemplateRead:
    return program_service.to_template_read(program_service.add_exercise(db, user, template_id, body))


@router.patch("/{template_id}/exercises/{template_exercise_id}")
def update_exercise(
    template_id: int, template_exercise_id: int, body: TemplateExerciseUpdate, user: CurrentUser, db: DbSession
) -> TemplateRead:
    template = program_service.update_exercise(db, user, template_id, template_exercise_id, body)
    return program_service.to_template_read(template)


@router.delete("/{template_id}/exercises/{template_exercise_id}")
def delete_exercise(template_id: int, template_exercise_id: int, user: CurrentUser, db: DbSession) -> TemplateRead:
    template = program_service.delete_exercise(db, user, template_id, template_exercise_id)
    return program_service.to_template_read(template)


@router.put("/{template_id}/exercise-order")
def reorder_exercises(template_id: int, body: ExerciseOrderUpdate, user: CurrentUser, db: DbSession) -> TemplateRead:
    template = program_service.reorder_exercises(db, user, template_id, body.template_exercise_ids)
    return program_service.to_template_read(template)
