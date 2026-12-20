"""Load the curated knowledge base (`knowledge_base/*.md`) into the database with embeddings.

Each Markdown file is one document; YAML front matter holds its metadata and every `## `
section becomes one chunk. Re-running is cheap: files whose content (and embedding model)
are unchanged are skipped, changed files are re-embedded, and deleted files are removed.

    python -m app.ai.ingest
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import dataclass, field
from pathlib import Path

import yaml
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.embeddings import Embedder
from app.models import KnowledgeChunk, KnowledgeDocument

FRONT_MATTER = re.compile(r"\A---\s*\n(.*?)\n---\s*\n(.*)\Z", re.DOTALL)
MAX_CHUNK_CHARS = 1500
EVIDENCE_TYPES = {"research", "practice"}


@dataclass
class Section:
    heading: str | None
    body: str


@dataclass
class ParsedDocument:
    slug: str
    title: str
    evidence: str
    topics: str
    citation: str | None
    url: str | None
    sections: list[Section]
    raw: str


@dataclass
class IngestStats:
    added: list[str] = field(default_factory=list)
    updated: list[str] = field(default_factory=list)
    unchanged: list[str] = field(default_factory=list)
    removed: list[str] = field(default_factory=list)


def parse_document(path: Path) -> ParsedDocument:
    raw = path.read_text(encoding="utf-8").replace("\r\n", "\n")
    match = FRONT_MATTER.match(raw)
    if not match:
        raise ValueError(f"{path.name}: missing YAML front matter")
    meta = yaml.safe_load(match.group(1)) or {}
    if not meta.get("title"):
        raise ValueError(f"{path.name}: front matter needs a title")
    evidence = str(meta.get("evidence", "research"))
    if evidence not in EVIDENCE_TYPES:
        raise ValueError(f"{path.name}: evidence must be one of {sorted(EVIDENCE_TYPES)}")
    topics = meta.get("topics") or ""
    if isinstance(topics, list):
        topics = ", ".join(str(t) for t in topics)
    citation = meta.get("citation")
    return ParsedDocument(
        slug=path.stem,
        title=str(meta["title"]),
        evidence=evidence,
        topics=str(topics),
        citation=str(citation).strip() if citation else None,
        url=meta.get("url"),
        sections=split_sections(match.group(2)),
        raw=raw,
    )


def split_sections(body: str) -> list[Section]:
    """Split on `## ` headings; long sections are split further on paragraph breaks."""
    sections: list[Section] = []
    heading: str | None = None
    lines: list[str] = []

    def flush() -> None:
        text = "\n".join(lines).strip()
        if text:
            sections.extend(Section(heading, part) for part in _split_long(text))

    for line in body.split("\n"):
        if line.startswith("## "):
            flush()
            heading, lines = line[3:].strip(), []
        elif not line.startswith("# "):  # a top-level title line is metadata, not content
            lines.append(line)
    flush()
    return sections


def _split_long(text: str) -> list[str]:
    if len(text) <= MAX_CHUNK_CHARS:
        return [text]
    parts, current = [], ""
    for paragraph in text.split("\n\n"):
        if current and len(current) + len(paragraph) + 2 > MAX_CHUNK_CHARS:
            parts.append(current)
            current = paragraph
        else:
            current = f"{current}\n\n{paragraph}" if current else paragraph
    parts.append(current)
    return parts


def embedding_text(doc: ParsedDocument, section: Section) -> str:
    """What gets embedded: the passage plus its title, heading and topics for context."""
    header = doc.title if not section.heading else f"{doc.title}: {section.heading}"
    topics = f"\nTopics: {doc.topics}" if doc.topics else ""
    return f"{header}{topics}\n\n{section.body}"


def content_hash(doc: ParsedDocument, model_name: str) -> str:
    return hashlib.sha256(f"{model_name}\n{doc.raw}".encode()).hexdigest()


def ingest_directory(db: Session, embedder: Embedder, directory: Path) -> IngestStats:
    """Sync the database with the Markdown files in `directory` and commit."""
    stats = IngestStats()
    files = sorted(p for p in directory.glob("*.md") if p.name.lower() != "readme.md")
    parsed = [parse_document(path) for path in files]  # parse everything first: fail before writing
    existing = {doc.slug: doc for doc in db.scalars(select(KnowledgeDocument))}

    for doc in parsed:
        digest = content_hash(doc, embedder.model_name)
        current = existing.pop(doc.slug, None)
        if current is not None and current.content_hash == digest:
            stats.unchanged.append(doc.slug)
            continue
        if current is not None:
            db.delete(current)
            db.flush()  # free the slug and content hash before re-inserting
        vectors = embedder.embed_documents([embedding_text(doc, s) for s in doc.sections])
        db.add(
            KnowledgeDocument(
                slug=doc.slug,
                title=doc.title,
                evidence=doc.evidence,
                source=f"knowledge_base/{doc.slug}.md",
                url=doc.url,
                citation=doc.citation,
                content_hash=digest,
                chunks=[
                    KnowledgeChunk(
                        chunk_index=i,
                        heading=section.heading,
                        content=section.body,
                        token_count=len(section.body.split()),
                        embedding=vector,
                        extra={"topics": doc.topics, "embedding_model": embedder.model_name},
                    )
                    for i, (section, vector) in enumerate(zip(doc.sections, vectors, strict=True))
                ],
            )
        )
        (stats.updated if current is not None else stats.added).append(doc.slug)

    for slug, stale in existing.items():
        db.delete(stale)
        stats.removed.append(slug)
    db.commit()
    return stats


def main() -> None:
    from app.ai.embeddings import get_embedder
    from app.config import get_settings
    from app.database import SessionLocal

    directory = get_settings().knowledge_base_dir
    with SessionLocal() as db:
        stats = ingest_directory(db, get_embedder(), directory)
    print(
        f"Knowledge base synced from {directory}: {len(stats.added)} added, {len(stats.updated)} updated, "
        f"{len(stats.unchanged)} unchanged, {len(stats.removed)} removed."
    )


if __name__ == "__main__":
    main()
