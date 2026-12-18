"""Check the template/workout exercise foreign keys at commit instead of per statement.

Deleting a user cascades to their custom exercises and to the workouts that use them. With an
immediate RESTRICT check, the exercise delete could run first and fail. A deferred NO ACTION check
still stops an exercise in use from being deleted, but only looks once the whole delete is done.

Revision ID: 509f06a688aa
Revises: f0d0f17c6388
Create Date: 2026-12-17 22:39:35.098110
"""

from collections.abc import Sequence

from alembic import op

revision: str = "509f06a688aa"
down_revision: str | Sequence[str] | None = "f0d0f17c6388"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLES = ("template_exercises", "workout_exercises")


def _recreate(table: str, **options) -> None:
    name = op.f(f"fk_{table}_exercise_id_exercises")
    op.drop_constraint(name, table, type_="foreignkey")
    op.create_foreign_key(name, table, "exercises", ["exercise_id"], ["id"], **options)


def upgrade() -> None:
    for table in TABLES:
        _recreate(table, ondelete="NO ACTION", deferrable=True, initially="DEFERRED")


def downgrade() -> None:
    for table in TABLES:
        _recreate(table, ondelete="RESTRICT")
