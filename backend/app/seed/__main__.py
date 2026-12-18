"""Seed (or update) the global exercise library.  Usage:  python -m app.seed

Idempotent: existing muscle groups and global exercises are updated by slug,
so running it again never creates duplicates.
"""

import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import SessionLocal
from app.models import Exercise, ExerciseMuscle, MuscleGroup
from app.models.enums import (
    Difficulty,
    ExerciseCategory,
    Mechanics,
    MovementPattern,
    MuscleRole,
    TrackingMethod,
)
from app.seed.data import ALTERNATIVES, EXERCISES, MUSCLE_GROUPS


def slugify(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def seed(db: Session) -> dict[str, int]:
    muscles: dict[str, MuscleGroup] = {m.slug: m for m in db.scalars(select(MuscleGroup))}
    for slug, name, region in MUSCLE_GROUPS:
        group = muscles.get(slug) or MuscleGroup(slug=slug)
        group.name, group.region = name, region
        db.add(group)
        muscles[slug] = group
    db.flush()

    existing = {e.slug: e for e in db.scalars(select(Exercise).where(Exercise.owner_user_id.is_(None)))}
    by_name: dict[str, Exercise] = {}
    for (
        name,
        category,
        pattern,
        mechanics,
        difficulty,
        tracking,
        primary,
        secondary,
        equipment,
        instructions,
    ) in EXERCISES:
        slug = slugify(name)
        exercise = existing.get(slug) or Exercise(slug=slug, owner_user_id=None)
        exercise.name = name
        exercise.category = ExerciseCategory(category)
        exercise.movement_pattern = MovementPattern(pattern)
        exercise.mechanics = Mechanics(mechanics)
        exercise.difficulty = Difficulty(difficulty)
        exercise.tracking_method = TrackingMethod(tracking)
        exercise.equipment = equipment
        exercise.instructions = instructions
        exercise.muscles = [ExerciseMuscle(muscle_group=muscles[m], role=MuscleRole.PRIMARY) for m in primary] + [
            ExerciseMuscle(muscle_group=muscles[m], role=MuscleRole.SECONDARY) for m in secondary
        ]
        db.add(exercise)
        by_name[name] = exercise
    db.flush()

    for a, b in ALTERNATIVES:
        first, second = by_name[a], by_name[b]
        if second not in first.alternatives:
            first.alternatives.append(second)
        if first not in second.alternatives:
            second.alternatives.append(first)

    db.commit()
    return {"muscle_groups": len(MUSCLE_GROUPS), "exercises": len(EXERCISES)}


def main() -> None:
    with SessionLocal() as db:
        counts = seed(db)
    print(f"Seeded {counts['muscle_groups']} muscle groups and {counts['exercises']} exercises.")


if __name__ == "__main__":
    main()
