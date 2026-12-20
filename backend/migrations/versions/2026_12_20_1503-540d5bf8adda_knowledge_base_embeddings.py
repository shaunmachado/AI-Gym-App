"""Knowledge base embeddings: pgvector extension, chunk embeddings and document identity.

Revision ID: 540d5bf8adda
Revises: 509f06a688aa
Create Date: 2026-12-20 15:03:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import Vector

revision: str = "540d5bf8adda"
down_revision: str | Sequence[str] | None = "509f06a688aa"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    # Phase 1 never wrote knowledge rows, so the new NOT NULL column needs no backfill.
    op.execute("DELETE FROM knowledge_documents")
    op.add_column("knowledge_documents", sa.Column("slug", sa.String(length=200), nullable=False))
    op.add_column(
        "knowledge_documents",
        sa.Column("evidence", sa.String(length=16), server_default="research", nullable=False),
    )
    op.create_unique_constraint(op.f("uq_knowledge_documents_slug"), "knowledge_documents", ["slug"])
    op.add_column("knowledge_chunks", sa.Column("heading", sa.String(length=300), nullable=True))
    op.add_column("knowledge_chunks", sa.Column("embedding", Vector(384), nullable=True))
    # Approximate nearest-neighbour index for cosine distance (the `<=>` operator).
    op.execute(
        "CREATE INDEX ix_knowledge_chunks_embedding ON knowledge_chunks "
        "USING hnsw (embedding vector_cosine_ops)"
    )


def downgrade() -> None:
    op.drop_index("ix_knowledge_chunks_embedding", table_name="knowledge_chunks")
    op.drop_column("knowledge_chunks", "embedding")
    op.drop_column("knowledge_chunks", "heading")
    op.drop_constraint(op.f("uq_knowledge_documents_slug"), "knowledge_documents", type_="unique")
    op.drop_column("knowledge_documents", "evidence")
    op.drop_column("knowledge_documents", "slug")
    # The vector extension is left installed: other objects may use it.
