"""Semantic search over the knowledge base with pgvector (cosine distance)."""

from __future__ import annotations

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.embeddings import Embedder
from app.models import KnowledgeChunk, KnowledgeDocument


@dataclass(frozen=True)
class Passage:
    chunk_id: int
    document_id: int
    title: str
    heading: str | None
    content: str
    evidence: str
    citation: str | None
    url: str | None
    score: float  # cosine similarity, 1.0 = identical direction


def search_knowledge(
    db: Session, embedder: Embedder, query: str, *, limit: int = 5, min_score: float = 0.0
) -> list[Passage]:
    vector = embedder.embed_query(query)
    distance = KnowledgeChunk.embedding.cosine_distance(vector)
    rows = db.execute(
        select(KnowledgeChunk, KnowledgeDocument, distance.label("distance"))
        .join(KnowledgeDocument, KnowledgeChunk.document_id == KnowledgeDocument.id)
        .where(KnowledgeChunk.embedding.is_not(None))
        .order_by(distance)
        .limit(limit)
    ).all()
    passages = [
        Passage(
            chunk_id=chunk.id,
            document_id=doc.id,
            title=doc.title,
            heading=chunk.heading,
            content=chunk.content,
            evidence=doc.evidence,
            citation=doc.citation,
            url=doc.url,
            score=round(1.0 - float(dist), 4),
        )
        for chunk, doc, dist in rows
    ]
    return [p for p in passages if p.score >= min_score]
