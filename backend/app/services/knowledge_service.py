"""Knowledge-base search and question answering (retrieval-augmented generation).

The question is embedded, the closest knowledge-base passages are fetched with pgvector,
and, when an LLM is configured, it writes an answer that cites those passages by number.
A short summary of the user's own food log, targets and profile goes with the question,
so personal questions ("am I eating enough protein?") get answers about their data.
Without an LLM the passages are returned on their own, so the feature still works offline.
"""

from __future__ import annotations

import re
from datetime import date

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.ai.embeddings import Embedder
from app.ai.prompts import KNOWLEDGE_ANSWER_SYSTEM, knowledge_answer_prompt
from app.ai.providers import LLM, LLMError
from app.ai.retrieval import Passage, search_knowledge
from app.ai.user_context import build_nutrition_context
from app.analytics.ranges import client_today
from app.config import get_settings
from app.models import KnowledgeChunk, KnowledgeDocument, User
from app.schemas.knowledge import AnswerStatus, AskResponse, KnowledgeDocumentRead, KnowledgePassage

ASK_PASSAGES = 5
CITATION = re.compile(r"\[(\d+(?:\s*,\s*\d+)*)\]")


def _to_schema(passages: list[Passage]) -> list[KnowledgePassage]:
    return [
        KnowledgePassage(
            number=i,
            chunk_id=p.chunk_id,
            document_id=p.document_id,
            title=p.title,
            heading=p.heading,
            content=p.content,
            evidence=p.evidence,
            citation=p.citation,
            url=p.url,
            score=p.score,
        )
        for i, p in enumerate(passages, start=1)
    ]


def cited_numbers(answer: str) -> set[int]:
    """Passage numbers an answer cites, from markers such as [1], [2][3] or [1, 4]."""
    return {int(n) for group in CITATION.findall(answer) for n in group.split(",")}


def search(db: Session, embedder: Embedder, query: str, limit: int) -> list[KnowledgePassage]:
    passages = search_knowledge(db, embedder, query, limit=limit, min_score=get_settings().rag_min_score)
    return _to_schema(passages)


def ask(
    db: Session, embedder: Embedder, llm: LLM | None, user: User, question: str, device_date: date | None = None
) -> AskResponse:
    """`device_date` is the calendar date on the user's device; it decides which day is "today"."""
    passages = search(db, embedder, question, ASK_PASSAGES)
    if not db.scalar(select(func.count()).select_from(KnowledgeChunk)):
        notice = "The knowledge base is empty. Load it with: python -m app.ai.ingest"
        return AskResponse(question=question, status=AnswerStatus.AI_ERROR, answer=None, notice=notice, passages=[])
    if llm is None:
        return AskResponse(
            question=question,
            status=AnswerStatus.AI_NOT_CONFIGURED,
            answer=None,
            notice="Written answers need an Anthropic API key (ANTHROPIC_API_KEY in .env). "
            "Here are the most relevant notes from the knowledge base.",
            passages=passages,
        )

    context = build_nutrition_context(db, user, client_today(device_date))
    prompt = knowledge_answer_prompt(
        question,
        [(p.number, f"{p.title} ({p.evidence})", _passage_text(p)) for p in passages],
        user_data=context.render() if context else None,
    )
    used_personal_data = context is not None
    try:
        completion = llm.complete(KNOWLEDGE_ANSWER_SYSTEM, prompt)
    except LLMError as exc:
        return AskResponse(
            question=question,
            status=AnswerStatus.AI_ERROR,
            answer=None,
            notice=exc.detail,
            passages=passages,
            used_personal_data=used_personal_data,
        )

    cited = cited_numbers(completion.text)
    for passage in passages:
        passage.cited = passage.number in cited
    notice = "The answer was cut short." if completion.truncated else None
    if not passages:
        notice = "No notes in the knowledge base matched this question, so the answer is general guidance."
    return AskResponse(
        question=question,
        status=AnswerStatus.ANSWERED,
        answer=completion.text,
        notice=notice,
        model=completion.model,
        passages=passages,
        used_personal_data=used_personal_data,
    )


def _passage_text(p: KnowledgePassage) -> str:
    return f"{p.heading}\n{p.content}" if p.heading else p.content


def list_documents(db: Session) -> list[KnowledgeDocumentRead]:
    rows = db.execute(
        select(KnowledgeDocument, func.count(KnowledgeChunk.id))
        .outerjoin(KnowledgeChunk, KnowledgeChunk.document_id == KnowledgeDocument.id)
        .group_by(KnowledgeDocument.id)
        .order_by(KnowledgeDocument.title)
    ).all()
    return [
        KnowledgeDocumentRead(
            id=doc.id,
            slug=doc.slug,
            title=doc.title,
            evidence=doc.evidence,
            citation=doc.citation,
            url=doc.url,
            chunk_count=count,
        )
        for doc, count in rows
    ]
