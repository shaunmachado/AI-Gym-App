"""AI recommendations, conversations, memory and the RAG knowledge base.

`knowledge_chunks.embedding` is a pgvector column, so the database needs the
pgvector extension (the docker-compose image includes it).
"""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from pgvector.sqlalchemy import Vector
from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, CreatedAtMixin, TimestampMixin, str_enum
from app.models.enums import (
    EvidenceStrength,
    MemoryCategory,
    MemorySource,
    MessageRole,
    RecommendationStatus,
    RecommendationType,
)


class AIRecommendation(TimestampMixin, Base):
    __tablename__ = "ai_recommendations"
    __table_args__ = (Index("ix_ai_recommendations_user_status", "user_id", "status"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    exercise_id: Mapped[int | None] = mapped_column(ForeignKey("exercises.id", ondelete="SET NULL"))
    workout_session_id: Mapped[int | None] = mapped_column(ForeignKey("workout_sessions.id", ondelete="SET NULL"))
    recommendation_type: Mapped[RecommendationType] = mapped_column(str_enum(RecommendationType))
    # The full validated structured recommendation (see Section 6.4 of the spec).
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB)
    reason: Mapped[str] = mapped_column(Text)
    evidence: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, server_default="{}")
    evidence_strength: Mapped[EvidenceStrength] = mapped_column(str_enum(EvidenceStrength, 16))
    status: Mapped[RecommendationStatus] = mapped_column(
        str_enum(RecommendationStatus, 16),
        default=RecommendationStatus.PENDING,
        server_default=RecommendationStatus.PENDING.value,
    )
    model_name: Mapped[str | None] = mapped_column(String(100))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AIConversation(TimestampMixin, Base):
    __tablename__ = "ai_conversations"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str | None] = mapped_column(String(200))
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    messages: Mapped[list[AIMessage]] = relationship(
        back_populates="conversation", cascade="all, delete-orphan", order_by="AIMessage.id"
    )


class AIMessage(CreatedAtMixin, Base):
    __tablename__ = "ai_messages"

    id: Mapped[int] = mapped_column(primary_key=True)
    conversation_id: Mapped[int] = mapped_column(ForeignKey("ai_conversations.id", ondelete="CASCADE"), index=True)
    role: Mapped[MessageRole] = mapped_column(str_enum(MessageRole, 16))
    content: Mapped[str] = mapped_column(Text)
    tool_calls: Mapped[list[dict[str, Any]] | None] = mapped_column(JSONB)
    model_name: Mapped[str | None] = mapped_column(String(100))

    conversation: Mapped[AIConversation] = relationship(back_populates="messages")


class AIMemory(TimestampMixin, Base):
    """A persistent personalization fact. Explicit (user-stated) memories outrank inferred ones."""

    __tablename__ = "ai_memories"
    __table_args__ = (Index("ix_ai_memories_user_active", "user_id", "is_active"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    category: Mapped[MemoryCategory] = mapped_column(str_enum(MemoryCategory))
    source: Mapped[MemorySource] = mapped_column(str_enum(MemorySource, 16))
    content: Mapped[str] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")


# Dimensions of the embedding model (BAAI/bge-small-en-v1.5). Changing models with another
# size needs a migration for the column.
EMBEDDING_DIMENSIONS = 384


class KnowledgeDocument(CreatedAtMixin, Base):
    """A curated fitness knowledge source used for retrieval-augmented generation."""

    __tablename__ = "knowledge_documents"

    id: Mapped[int] = mapped_column(primary_key=True)
    # Stable identity of the source, e.g. the knowledge_base file name without ".md".
    slug: Mapped[str] = mapped_column(String(200), unique=True)
    # "research" summarises published studies; "practice" is coaching guidance.
    evidence: Mapped[str] = mapped_column(String(16), default="research", server_default="research")
    title: Mapped[str] = mapped_column(String(300))
    source: Mapped[str | None] = mapped_column(String(300))
    url: Mapped[str | None] = mapped_column(String(1000))
    authors: Mapped[str | None] = mapped_column(String(500))
    published_on: Mapped[date | None] = mapped_column(Date)
    citation: Mapped[str | None] = mapped_column(Text)
    content_hash: Mapped[str] = mapped_column(String(64), unique=True)

    chunks: Mapped[list[KnowledgeChunk]] = relationship(
        back_populates="document", cascade="all, delete-orphan", order_by="KnowledgeChunk.chunk_index"
    )


class KnowledgeChunk(CreatedAtMixin, Base):
    __tablename__ = "knowledge_chunks"
    __table_args__ = (
        UniqueConstraint("document_id", "chunk_index"),
        Index(
            "ix_knowledge_chunks_embedding",
            "embedding",
            postgresql_using="hnsw",
            postgresql_ops={"embedding": "vector_cosine_ops"},
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    document_id: Mapped[int] = mapped_column(ForeignKey("knowledge_documents.id", ondelete="CASCADE"))
    chunk_index: Mapped[int] = mapped_column(Integer)
    heading: Mapped[str | None] = mapped_column(String(300))
    content: Mapped[str] = mapped_column(Text)
    token_count: Mapped[int | None] = mapped_column(Integer)
    embedding: Mapped[list[float] | None] = mapped_column(Vector(EMBEDDING_DIMENSIONS))
    extra: Mapped[dict[str, Any]] = mapped_column("metadata", JSONB, default=dict, server_default="{}")

    document: Mapped[KnowledgeDocument] = relationship(back_populates="chunks")
