"""LLM access. The rest of the app depends on the small `LLM` protocol, so tests use a fake."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from functools import lru_cache
from typing import Protocol

import anthropic

from app.config import get_settings

logger = logging.getLogger(__name__)


class LLMError(Exception):
    """The model could not produce an answer. `detail` is safe to show to the user."""

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


class LLMRefusal(LLMError):
    pass


@dataclass(frozen=True)
class Completion:
    text: str
    model: str
    truncated: bool = False


class LLM(Protocol):
    def complete(self, system: str, prompt: str) -> Completion: ...


class AnthropicLLM:
    def __init__(self, api_key: str, model: str) -> None:
        self.client = anthropic.Anthropic(api_key=api_key)
        self.model = model

    def complete(self, system: str, prompt: str) -> Completion:
        try:
            response = self.client.beta.messages.create(
                model=self.model,
                max_tokens=8000,
                system=system,
                messages=[{"role": "user", "content": prompt}],
                # Short Q&A: low effort keeps answers fast and cheap.
                output_config={"effort": "low"},
                # If a safety classifier declines, the API retries on a suitable fallback model.
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
            )
        except anthropic.AuthenticationError as exc:
            logger.warning("Anthropic authentication failed: %s", exc)
            raise LLMError("The AI service rejected the API key. Check ANTHROPIC_API_KEY in .env.") from exc
        except anthropic.RateLimitError as exc:
            raise LLMError("The AI service is busy right now. Try again in a minute.") from exc
        except anthropic.APIStatusError as exc:
            logger.warning("Anthropic API error %s: %s", exc.status_code, exc)
            raise LLMError("The AI service returned an error. Try again later.") from exc
        except anthropic.APIConnectionError as exc:
            raise LLMError("Could not reach the AI service. Check your internet connection.") from exc

        if response.stop_reason == "refusal":
            raise LLMRefusal("The AI declined to answer this question.")
        text = "".join(block.text for block in response.content if block.type == "text").strip()
        if not text:
            raise LLMError("The AI returned an empty answer. Try rephrasing the question.")
        return Completion(text=text, model=response.model, truncated=response.stop_reason == "max_tokens")


@lru_cache
def _anthropic_llm(api_key: str, model: str) -> AnthropicLLM:
    return AnthropicLLM(api_key, model)


def get_llm() -> LLM | None:
    """FastAPI dependency: the configured LLM, or None when no API key is set."""
    settings = get_settings()
    if settings.anthropic_api_key is None or not settings.anthropic_api_key.get_secret_value():
        return None
    return _anthropic_llm(settings.anthropic_api_key.get_secret_value(), settings.anthropic_model)
