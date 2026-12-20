"""Text embeddings for retrieval.

The default embedder runs a small open model locally with fastembed (ONNX, CPU), so
retrieval needs no API key. Tests swap in a deterministic fake through `get_embedder`.
"""

from __future__ import annotations

from functools import lru_cache
from threading import Lock
from typing import TYPE_CHECKING, Protocol

from app.config import get_settings

if TYPE_CHECKING:
    from fastembed import TextEmbedding


class Embedder(Protocol):
    model_name: str

    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...

    def embed_query(self, text: str) -> list[float]: ...


class FastEmbedEmbedder:
    """Local embedding model. Loaded on first use (the first call downloads it, about 130 MB)."""

    def __init__(self, model_name: str) -> None:
        self.model_name = model_name
        self._model: TextEmbedding | None = None
        self._lock = Lock()

    def _load(self) -> TextEmbedding:
        with self._lock:
            if self._model is None:
                from fastembed import TextEmbedding

                self._model = TextEmbedding(self.model_name)
            return self._model

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [vector.tolist() for vector in self._load().embed(texts)]

    def embed_query(self, text: str) -> list[float]:
        # query_embed adds the instruction prefix that BGE models expect on queries.
        return next(iter(self._load().query_embed([text]))).tolist()


@lru_cache
def get_embedder() -> Embedder:
    """FastAPI dependency (and CLI helper) returning the shared embedder."""
    return FastEmbedEmbedder(get_settings().embedding_model)
