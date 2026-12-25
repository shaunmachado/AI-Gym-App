"""AI coach endpoints. Phase 8 (RAG): search the knowledge base and ask questions about it.

Answers also use a short summary of the user's own food log, nutrition targets and profile.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.ai.embeddings import Embedder, get_embedder
from app.ai.providers import LLM, get_llm
from app.auth.dependencies import CurrentUser, DbSession
from app.schemas.knowledge import AskRequest, AskResponse, KnowledgeDocumentRead, KnowledgePassage
from app.services import knowledge_service

router = APIRouter(prefix="/ai", tags=["ai"])

EmbedderDep = Annotated[Embedder, Depends(get_embedder)]
LLMDep = Annotated[LLM | None, Depends(get_llm)]


@router.get("/knowledge/search")
def search_knowledge(
    user: CurrentUser,
    db: DbSession,
    embedder: EmbedderDep,
    q: Annotated[str, Query(min_length=2, max_length=500)],
    limit: Annotated[int, Query(ge=1, le=20)] = 5,
) -> list[KnowledgePassage]:
    """Knowledge-base passages most similar to `q`, best first. Weak matches are left out."""
    return knowledge_service.search(db, embedder, q, limit)


@router.post("/knowledge/ask")
def ask_knowledge(
    data: AskRequest, user: CurrentUser, db: DbSession, embedder: EmbedderDep, llm: LLMDep
) -> AskResponse:
    """Answer a training or nutrition question from the knowledge base, citing the passages used.

    The user's food log, targets and profile go with the question (`used_personal_data`);
    `today` is the date on their device, so "today" in the log is their day and not the server's.
    Without an Anthropic API key, `status` is `ai_not_configured` and only passages are returned.
    """
    return knowledge_service.ask(db, embedder, llm, user, data.question, data.today)


@router.get("/knowledge/documents")
def list_documents(user: CurrentUser, db: DbSession) -> list[KnowledgeDocumentRead]:
    """Every document in the knowledge base, with its citation and number of passages."""
    return knowledge_service.list_documents(db)
