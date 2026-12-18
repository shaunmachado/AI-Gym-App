"""Profile, preference and goal management for the authenticated user."""

from datetime import UTC, datetime

from sqlalchemy.orm import Session

from app.models import User, UserGoal
from app.models.enums import FitnessGoal
from app.schemas.user import PreferencesUpdate, ProfileUpdate
from app.utils.errors import UnprocessableError


def current_goals(user: User) -> list[UserGoal]:
    return [goal for goal in user.goals if goal.ended_at is None]


def update_profile(db: Session, user: User, changes: ProfileUpdate) -> User:
    for field, value in changes.model_dump(exclude_unset=True).items():
        setattr(user.profile, field, value)
    db.commit()
    db.refresh(user)
    return user


def update_preferences(db: Session, user: User, changes: PreferencesUpdate) -> User:
    prefs = user.preferences
    data = changes.model_dump(exclude_unset=True)
    rep_min = data.get("preferred_rep_min", prefs.preferred_rep_min)
    rep_max = data.get("preferred_rep_max", prefs.preferred_rep_max)
    if rep_min is not None and rep_max is not None and rep_min > rep_max:
        raise UnprocessableError("preferred_rep_min must not exceed preferred_rep_max")
    for field, value in data.items():
        setattr(prefs, field, value)
    db.commit()
    db.refresh(user)
    return user


def set_goals(db: Session, user: User, goals: list[FitnessGoal], primary: FitnessGoal | None) -> list[UserGoal]:
    """Make `goals` the user's current goals.

    Goals that stay keep their original start date; dropped goals get `ended_at`
    so the goal history is preserved for the AI and analytics.
    """
    now = datetime.now(UTC)
    primary = primary or goals[0]
    active = {goal.goal: goal for goal in current_goals(user)}
    for goal_type, record in active.items():
        if goal_type not in goals:
            record.ended_at = now
    for goal_type in goals:
        record = active.get(goal_type)
        if record is None:
            record = UserGoal(goal=goal_type, started_at=now)
            user.goals.append(record)
        record.is_primary = goal_type == primary
    db.commit()
    db.refresh(user)
    return current_goals(user)
