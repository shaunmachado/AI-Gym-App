"""Schemas for knowledge-base search and questions (RAG)."""

from datetime import date
from enum import StrEnum

from pydantic import BaseModel, Field, field_validator


class KnowledgePassage(BaseModel):
    number: int = Field(description="1-based position; answers cite passages as [number]")
    chunk_id: int
    document_id: int
    title: str
    heading: str | None
    content: str
    evidence: str = Field(description='"research" (published studies) or "practice" (coaching guidance)')
    citation: str | None
    url: str | None
    score: float = Field(description="Cosine similarity to the question, 0 to 1")
    cited: bool = Field(default=False, description="Whether the written answer cites this passage")


class AskRequest(BaseModel):
    question: str = Field(min_length=3, max_length=1000)
    today: date | None = Field(
        default=None,
        description="The calendar date on the user's device (YYYY-MM-DD), so the food log's days match theirs. "
        "Used when within a day of the UTC date; otherwise the UTC date is used.",
    )

    @field_validator("question")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = value.strip()
        if len(value) < 3:
            raise ValueError("Ask a question of at least 3 characters")
        return value


class AnswerStatus(StrEnum):
    ANSWERED = "answered"
    AI_NOT_CONFIGURED = "ai_not_configured"
    AI_ERROR = "ai_error"


class AskResponse(BaseModel):
    question: str
    status: AnswerStatus
    answer: str | None = Field(description="Written answer citing passages as [n]; null when none was written")
    notice: str | None = Field(default=None, description="Why there is no written answer, or a caveat")
    model: str | None = None
    passages: list[KnowledgePassage]
    used_personal_data: bool = Field(
        default=False,
        description="Whether the user's own food log, targets or profile were sent to the model with the question. "
        "False whenever no model was asked (no API key, empty knowledge base).",
    )


class KnowledgeDocumentRead(BaseModel):
    id: int
    slug: str
    title: str
    evidence: str
    citation: str | None
    url: str | None
    chunk_count: int
