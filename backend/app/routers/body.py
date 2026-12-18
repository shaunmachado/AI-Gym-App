from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.auth.dependencies import CurrentUser, DbSession
from app.schemas.body import BodyMeasurementCreate, BodyMeasurementRead, BodyMeasurementUpdate
from app.schemas.common import Page
from app.services import body_service

router = APIRouter(prefix="/body-measurements", tags=["body"])


@router.get("")
def list_measurements(
    user: CurrentUser,
    db: DbSession,
    limit: Annotated[int, Query(ge=1, le=500)] = 100,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[BodyMeasurementRead]:
    items, total = body_service.list_measurements(db, user, limit, offset)
    return Page(items=[BodyMeasurementRead.model_validate(m) for m in items], total=total, limit=limit, offset=offset)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_measurement(data: BodyMeasurementCreate, user: CurrentUser, db: DbSession) -> BodyMeasurementRead:
    return BodyMeasurementRead.model_validate(body_service.create_measurement(db, user, data))


@router.patch("/{measurement_id}")
def update_measurement(
    measurement_id: int, changes: BodyMeasurementUpdate, user: CurrentUser, db: DbSession
) -> BodyMeasurementRead:
    return BodyMeasurementRead.model_validate(body_service.update_measurement(db, user, measurement_id, changes))


@router.delete("/{measurement_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_measurement(measurement_id: int, user: CurrentUser, db: DbSession) -> Response:
    body_service.delete_measurement(db, user, measurement_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
