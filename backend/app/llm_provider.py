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
    async def embed(self, text: str) -> list[float] | None: ...


class OllamaProvider:
    name = "ollama"

    def __init__(self, base_url: str, model: str, embedding_model: str):
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.embedding_model = embedding_model

    async def chat(self, messages: list[dict[str, str]], **options: Any) -> ModelReply:
        body = {
            "model": self.model,
            "messages": messages,
            "stream": False,
            "format": "json",
            "options": options or {
                "temperature": 0.65,
                "top_p": 0.9,
                "num_ctx": 8192,
                "num_predict": 384,
            },
            "keep_alive": "-1h",
        }
        async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=5.0)) as client:
            response = await client.post(f"{self.base_url}/api/chat", json=body)
            response.raise_for_status()
            content = response.json().get("message", {}).get("content", "")
        return ModelReply(content=content, model=self.model)

    async def embed(self, text: str) -> list[float] | None:
        if not text.strip():
            return None
        async with httpx.AsyncClient(timeout=httpx.Timeout(25.0, connect=3.0)) as client:
            response = await client.post(
                f"{self.base_url}/api/embed",
                json={"model": self.embedding_model, "input": text[:4000]},
            )
            response.raise_for_status()
            vectors = response.json().get("embeddings") or []
        vector = vectors[0] if vectors else None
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
