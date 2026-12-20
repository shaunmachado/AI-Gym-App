"""Knowledge base (RAG): ingestion, pgvector search, and answers that cite their sources.

A deterministic bag-of-words embedder and a fake LLM stand in for the real models, so
these tests need no model download and no API key.
"""

import hashlib
import math
import re
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace

import anthropic
import httpx2
import pytest
from sqlalchemy import func, select

from app.ai.embeddings import get_embedder
from app.ai.ingest import ingest_directory, parse_document, split_sections
from app.ai.providers import AnthropicLLM, Completion, LLMError, LLMRefusal, get_llm
from app.config import get_settings
from app.main import app
from app.models import KnowledgeChunk, KnowledgeDocument
from app.models.ai import EMBEDDING_DIMENSIONS
from app.services.knowledge_service import cited_numbers

ASK = "/api/v1/ai/knowledge/ask"
SEARCH = "/api/v1/ai/knowledge/search"
REAL_KB = Path(__file__).resolve().parents[2] / "knowledge_base"


class FakeEmbedder:
    model_name = "fake-bag-of-words"

    def _vector(self, text: str) -> list[float]:
        vector = [0.0] * EMBEDDING_DIMENSIONS
        for word in re.findall(r"[a-z]+", text.lower()):
            if len(word) > 3:
                vector[int(hashlib.md5(word.encode()).hexdigest(), 16) % EMBEDDING_DIMENSIONS] += 1.0
        norm = math.sqrt(sum(v * v for v in vector)) or 1.0
        return [v / norm for v in vector]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(t) for t in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._vector(text)


class FakeLLM:
    def __init__(self, text: str = "Rest two to three minutes between heavy sets [1].", error: LLMError | None = None):
        self.text, self.error, self.calls = text, error, []

    def complete(self, system: str, prompt: str) -> Completion:
        self.calls.append((system, prompt))
        if self.error:
            raise self.error
        return Completion(text=self.text, model="fake-model")


REST_DOC = """---
title: Rest between sets
topics: rest intervals, rest timer
evidence: research
citation: |
  Example A. Rest interval study. J Example. 2018;1:1-2.
url: https://example.org/rest
---

## How long to rest

Resting longer between heavy squat sets lets you lift more reps on the following sets.

## Isolation work

Shorter rests suit curls and lateral raises.
"""

PROTEIN_DOC = """---
title: Protein intake
topics: protein, nutrition
evidence: practice
citation: Written for tests.
---

## Daily protein

Eating enough protein every day supports muscle growth from training.
"""


@pytest.fixture
def embedder() -> Iterator[FakeEmbedder]:
    fake = FakeEmbedder()
    app.dependency_overrides[get_embedder] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_embedder, None)


@pytest.fixture
def low_threshold(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(get_settings(), "rag_min_score", 0.1)


@pytest.fixture
def kb_dir(tmp_path: Path) -> Path:
    (tmp_path / "rest.md").write_text(REST_DOC, encoding="utf-8")
    (tmp_path / "protein.md").write_text(PROTEIN_DOC, encoding="utf-8")
    (tmp_path / "README.md").write_text("# Not a document", encoding="utf-8")
    return tmp_path


@pytest.fixture
def loaded_kb(db, embedder: FakeEmbedder, kb_dir: Path, low_threshold) -> Path:
    ingest_directory(db, embedder, kb_dir)
    return kb_dir


def use_llm(llm: FakeLLM | None) -> None:
    app.dependency_overrides[get_llm] = lambda: llm


# --- parsing -----------------------------------------------------------------------------


def test_parse_document_reads_front_matter_and_sections(kb_dir: Path) -> None:
    doc = parse_document(kb_dir / "rest.md")
    assert (doc.slug, doc.title, doc.evidence) == ("rest", "Rest between sets", "research")
    assert doc.citation.startswith("Example A.")
    assert doc.url == "https://example.org/rest"
    assert [s.heading for s in doc.sections] == ["How long to rest", "Isolation work"]


def test_parse_document_rejects_bad_files(tmp_path: Path) -> None:
    (tmp_path / "plain.md").write_text("## No front matter\ntext", encoding="utf-8")
    with pytest.raises(ValueError, match="front matter"):
        parse_document(tmp_path / "plain.md")
    (tmp_path / "bad.md").write_text("---\ntitle: X\nevidence: rumour\n---\ntext", encoding="utf-8")
    with pytest.raises(ValueError, match="evidence"):
        parse_document(tmp_path / "bad.md")


def test_long_sections_are_split_on_paragraphs() -> None:
    body = "## Long\n\n" + "\n\n".join("word " * 150 for _ in range(4))
    sections = split_sections(body)
    assert len(sections) > 1
    assert all(s.heading == "Long" and len(s.body) <= 1500 for s in sections)


def test_every_real_knowledge_base_note_parses_with_a_citation() -> None:
    files = [p for p in REAL_KB.glob("*.md") if p.name != "README.md"]
    assert len(files) >= 10
    for path in files:
        doc = parse_document(path)
        assert doc.citation, path.name
        assert doc.sections, path.name


# --- ingestion ---------------------------------------------------------------------------


def test_ingest_adds_skips_updates_and_removes(db, embedder: FakeEmbedder, kb_dir: Path) -> None:
    stats = ingest_directory(db, embedder, kb_dir)
    assert sorted(stats.added) == ["protein", "rest"]
    assert db.scalar(select(func.count()).select_from(KnowledgeChunk)) == 3
    chunk = db.scalar(select(KnowledgeChunk).where(KnowledgeChunk.heading == "How long to rest"))
    assert len(chunk.embedding) == EMBEDDING_DIMENSIONS

    assert sorted(ingest_directory(db, embedder, kb_dir).unchanged) == ["protein", "rest"]

    (kb_dir / "protein.md").write_text(PROTEIN_DOC + "\n## Timing\n\nSpread it over meals.\n", encoding="utf-8")
    (kb_dir / "rest.md").unlink()
    stats = ingest_directory(db, embedder, kb_dir)
    assert (stats.updated, stats.removed) == (["protein"], ["rest"])
    assert db.scalars(select(KnowledgeDocument.slug)).all() == ["protein"]
    assert db.scalar(select(func.count()).select_from(KnowledgeChunk)) == 2


def test_ingest_loads_the_real_knowledge_base(db, embedder: FakeEmbedder) -> None:
    stats = ingest_directory(db, embedder, REAL_KB)
    assert len(stats.added) >= 10
    assert db.scalar(select(func.count()).select_from(KnowledgeChunk)) >= 30


# --- search ------------------------------------------------------------------------------


def test_search_returns_the_closest_passage_first(client, auth_headers, loaded_kb) -> None:
    response = client.get(SEARCH, params={"q": "how long should I rest between squat sets"}, headers=auth_headers)
    assert response.status_code == 200, response.text
    results = response.json()
    assert results[0]["heading"] == "How long to rest"
    assert results[0]["title"] == "Rest between sets"
    assert results[0]["citation"].startswith("Example A.")
    assert [r["number"] for r in results] == list(range(1, len(results) + 1))
    assert results == sorted(results, key=lambda r: -r["score"])


def test_search_leaves_out_weak_matches(client, auth_headers, loaded_kb, monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "rag_min_score", 0.99)
    assert client.get(SEARCH, params={"q": "rest between squat sets"}, headers=auth_headers).json() == []


def test_knowledge_endpoints_require_login(client, loaded_kb) -> None:
    assert client.get(SEARCH, params={"q": "rest"}).status_code == 401
    assert client.post(ASK, json={"question": "How long to rest?"}).status_code == 401
    assert client.get("/api/v1/ai/knowledge/documents").status_code == 401


def test_documents_lists_sources_with_chunk_counts(client, auth_headers, loaded_kb) -> None:
    docs = client.get("/api/v1/ai/knowledge/documents", headers=auth_headers).json()
    assert [(d["slug"], d["evidence"], d["chunk_count"]) for d in docs] == [
        ("protein", "practice", 1),
        ("rest", "research", 2),
    ]


# --- ask ---------------------------------------------------------------------------------


def test_ask_without_an_api_key_returns_passages_only(client, auth_headers, loaded_kb) -> None:
    use_llm(None)
    body = client.post(ASK, json={"question": "How long should I rest between squat sets?"}, headers=auth_headers)
    body = body.json()
    assert body["status"] == "ai_not_configured"
    assert body["answer"] is None
    assert "ANTHROPIC_API_KEY" in body["notice"]
    assert body["passages"][0]["heading"] == "How long to rest"


def test_ask_answers_from_passages_and_marks_cited_ones(client, auth_headers, loaded_kb) -> None:
    llm = FakeLLM()
    use_llm(llm)
    body = client.post(ASK, json={"question": "  How long should I rest between squat sets?  "}, headers=auth_headers)
    body = body.json()
    assert body["status"] == "answered"
    assert body["answer"] == "Rest two to three minutes between heavy sets [1]."
    assert body["model"] == "fake-model"
    assert body["question"] == "How long should I rest between squat sets?"
    assert body["passages"][0]["cited"] is True
    assert all(not p["cited"] for p in body["passages"][1:])

    system, prompt = llm.calls[0]
    assert "Cite each passage" in system
    assert '<passage number="1" source="Rest between sets (research)">' in prompt
    assert "Resting longer between heavy squat sets" in prompt
    assert "How long should I rest between squat sets?" in prompt


def test_ask_with_no_matching_passages_still_answers_but_says_so(client, auth_headers, loaded_kb, monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "rag_min_score", 0.99)
    llm = FakeLLM("The notes don't cover this. General guidance: ...")
    use_llm(llm)
    body = client.post(ASK, json={"question": "Is creatine safe?"}, headers=auth_headers).json()
    assert body["status"] == "answered"
    assert body["passages"] == []
    assert "general guidance" in body["notice"]
    assert "No passages in the knowledge base matched" in llm.calls[0][1]


def test_ask_reports_an_ai_error_but_keeps_the_passages(client, auth_headers, loaded_kb) -> None:
    use_llm(FakeLLM(error=LLMError("The AI service is busy right now. Try again in a minute.")))
    body = client.post(ASK, json={"question": "How long to rest between sets?"}, headers=auth_headers).json()
    assert body["status"] == "ai_error"
    assert body["notice"].startswith("The AI service is busy")
    assert body["passages"]


def test_ask_on_an_empty_knowledge_base_says_how_to_load_it(client, auth_headers, embedder) -> None:
    use_llm(FakeLLM())
    body = client.post(ASK, json={"question": "How long to rest?"}, headers=auth_headers).json()
    assert body["status"] == "ai_error"
    assert "app.ai.ingest" in body["notice"]


@pytest.mark.parametrize("question", ["", "  ", "hi", "x" * 1001])
def test_ask_validates_the_question(client, auth_headers, loaded_kb, question) -> None:
    assert client.post(ASK, json={"question": question}, headers=auth_headers).status_code == 422


def test_cited_numbers() -> None:
    assert cited_numbers("A [1]. B [2][3]. C [1, 4]. Not [x] or [].") == {1, 2, 3, 4}


# --- Anthropic provider (the SDK client is faked; no network) ----------------------------


def _llm_with(response=None, error: Exception | None = None):
    calls = []

    def create(**kwargs):
        calls.append(kwargs)
        if error:
            raise error
        return response

    llm = AnthropicLLM(api_key="test-key", model="claude-opus-5-5")
    llm.client = SimpleNamespace(beta=SimpleNamespace(messages=SimpleNamespace(create=create)))
    return llm, calls


def _response(stop_reason="end_turn", texts=("Answer [1].",)):
    content = [SimpleNamespace(type="thinking", thinking="")] + [SimpleNamespace(type="text", text=t) for t in texts]
    return SimpleNamespace(stop_reason=stop_reason, content=content, model="claude-opus-5-5")


def test_anthropic_llm_sends_the_request_and_joins_text_blocks() -> None:
    llm, calls = _llm_with(_response(texts=("Part one ", "part two [1].")))
    completion = llm.complete("system prompt", "user prompt")
    assert completion == Completion(text="Part one part two [1].", model="claude-opus-5-5")
    sent = calls[0]
    assert sent["model"] == "claude-opus-5-5"
    assert sent["system"] == "system prompt"
    assert sent["messages"] == [{"role": "user", "content": "user prompt"}]
    assert sent["fallbacks"] == "default"
    assert sent["betas"] == ["server-side-fallback-2026-07-01"]


def test_anthropic_llm_handles_refusal_and_truncation() -> None:
    with pytest.raises(LLMRefusal):
        _llm_with(_response(stop_reason="refusal", texts=()))[0].complete("s", "p")
    assert _llm_with(_response(stop_reason="max_tokens"))[0].complete("s", "p").truncated is True


def test_anthropic_llm_turns_sdk_errors_into_friendly_messages() -> None:
    request = httpx2.Request("POST", "https://api.anthropic.com/v1/messages")
    llm, _ = _llm_with(error=anthropic.APIConnectionError(request=request))
    with pytest.raises(LLMError, match="Could not reach"):
        llm.complete("s", "p")


def test_get_llm_is_none_without_an_api_key(monkeypatch) -> None:
    monkeypatch.setattr(get_settings(), "anthropic_api_key", None)
    assert get_llm() is None
