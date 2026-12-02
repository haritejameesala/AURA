"""Provider abstraction for local and future hosted language models."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from .config import settings


@dataclass
class ModelReply:
    content: str
    model: str


class LLMProvider(Protocol):
    name: str

    async def chat(self, messages: list[dict[str, str]], **options: Any) -> ModelReply: ...
    async def embed(self, text: str) -> list[float] | None:
        """Support both current and legacy Ollama embedding API routes."""
        if not text.strip():
            return None
        async with httpx.AsyncClient(timeout=httpx.Timeout(25.0, connect=3.0)) as client:
            response = await client.post(
                f"{self.base_url}/api/embed",
                json={"model": self.embedding_model, "input": text[:4000]},
            )
            if response.status_code == 404:
                response = await client.post(
                    f"{self.base_url}/api/embeddings",
                    json={"model": self.embedding_model, "prompt": text[:4000]},
                )
            response.raise_for_status()
            payload = response.json()
        vectors = payload.get("embeddings") or []
        vector = vectors[0] if vectors else payload.get("embedding")
        if not isinstance(vector, list) or len(vector) != 768:
            return None
        return [float(value) for value in vector]


def get_provider() -> LLMProvider:
    """Single provider factory; swap this implementation without changing the agent."""
    return OllamaProvider(
        settings.ollama_base_url,
        settings.ollama_model,
        settings.ollama_embedding_model,
    )


provider = get_provider()
