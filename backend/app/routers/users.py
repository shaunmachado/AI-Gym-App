from fastapi import APIRouter

from app.auth.dependencies import CurrentUser, DbSession
from app.models import User
from app.schemas.user import GoalRead, GoalsUpdate, PreferencesRead, PreferencesUpdate, ProfileUpdate, UserRead
from app.services import user_service

router = APIRouter(prefix="/users/me", tags=["users"])


def _user_read(user: User) -> UserRead:
    return UserRead.model_validate(
        {
            "id": user.id,
            "email": user.email,
            "created_at": user.created_at,
            "profile": user.profile,
            "goals": user_service.current_goals(user),
        }
    )


@router.get("")
def read_me(user: CurrentUser) -> UserRead:
    return _user_read(user)


@router.patch("")
def update_me(body: ProfileUpdate, user: CurrentUser, db: DbSession) -> UserRead:
    return _user_read(user_service.update_profile(db, user, body))


@router.get("/preferences")
def read_preferences(user: CurrentUser) -> PreferencesRead:
    return PreferencesRead.model_validate(user.preferences)


@router.patch("/preferences")
def update_preferences(body: PreferencesUpdate, user: CurrentUser, db: DbSession) -> PreferencesRead:
    return PreferencesRead.model_validate(user_service.update_preferences(db, user, body).preferences)


@router.get("/goals")
def read_goals(user: CurrentUser) -> list[GoalRead]:
    return [GoalRead.model_validate(goal) for goal in user_service.current_goals(user)]


@router.put("/goals")
def replace_goals(body: GoalsUpdate, user: CurrentUser, db: DbSession) -> list[GoalRead]:
    goals = user_service.set_goals(db, user, body.goals, body.primary)
    return [GoalRead.model_validate(goal) for goal in goals]
