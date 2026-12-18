from datetime import date

from fastapi import APIRouter, Response, status

from app.auth.dependencies import CurrentUser, DbSession
from app.schemas.program import (
    NextWorkoutRead,
    ProgramCreate,
    ProgramRead,
    ProgramSummary,
    ProgramUpdate,
    ProgramVersionRead,
)
from app.services import program_service

router = APIRouter(prefix="/programs", tags=["programs"])


@router.get("")
def list_programs(user: CurrentUser, db: DbSession, include_archived: bool = False) -> list[ProgramSummary]:
    programs = program_service.list_programs(db, user, include_archived=include_archived)
    return [program_service.to_program_summary(p) for p in programs]


@router.post("", status_code=status.HTTP_201_CREATED)
def create_program(body: ProgramCreate, user: CurrentUser, db: DbSession) -> ProgramRead:
    return program_service.to_program_read(program_service.create_program(db, user, body))


@router.get("/active/next-workout")
def next_workout(user: CurrentUser, db: DbSession, today: date | None = None) -> NextWorkoutRead:
    """Today's workout in the active program. `today` (YYYY-MM-DD) overrides the server's UTC date."""
    return program_service.next_workout(db, user, today)


@router.get("/{program_id}")
def get_program(program_id: int, user: CurrentUser, db: DbSession) -> ProgramRead:
    return program_service.to_program_read(program_service.get_program(db, user, program_id))


@router.patch("/{program_id}")
def update_program(program_id: int, body: ProgramUpdate, user: CurrentUser, db: DbSession) -> ProgramRead:
    return program_service.to_program_read(program_service.update_program(db, user, program_id, body))


@router.delete("/{program_id}", status_code=status.HTTP_204_NO_CONTENT)
def archive_program(program_id: int, user: CurrentUser, db: DbSession) -> Response:
    """Archive the program (it is kept for history and deactivated)."""
    program_service.archive_program(db, user, program_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{program_id}/restore")
def restore_program(program_id: int, user: CurrentUser, db: DbSession) -> ProgramRead:
    return program_service.to_program_read(program_service.restore_program(db, user, program_id))


@router.post("/{program_id}/activate")
def activate_program(program_id: int, user: CurrentUser, db: DbSession) -> ProgramRead:
    return program_service.to_program_read(program_service.activate_program(db, user, program_id))


@router.post("/{program_id}/duplicate", status_code=status.HTTP_201_CREATED)
def duplicate_program(program_id: int, user: CurrentUser, db: DbSession) -> ProgramRead:
    return program_service.to_program_read(program_service.duplicate_program(db, user, program_id))


@router.get("/{program_id}/versions")
def list_versions(program_id: int, user: CurrentUser, db: DbSession) -> list[ProgramVersionRead]:
    return program_service.list_versions(db, user, program_id)
