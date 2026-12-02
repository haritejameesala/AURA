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
    """Async Ollama chat and embedding provider."""

    name = "ollama"

    def __init__(self, base_url: str, model: str, embedding_model: str) -> None:
        self.base_url = base_url.rstrip("/")
        self.model = model
        self.embedding_model = embedding_model

    async def chat(self, messages: list[dict[str, str]], **options: Any) -> ModelReply:
        payload: dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "stream": False,
            "keep_alive": "-1h",
        }
        # Ollama generation controls belong under "options"; response format
        # is a top-level API field. Accept both our flat call style and an
        # explicitly supplied options dictionary.
        request_options = options.pop("options", None)
        ollama_options = dict(request_options) if isinstance(request_options, dict) else {}
        option_names = {
            "temperature", "top_p", "top_k", "num_ctx", "num_predict",
            "repeat_penalty", "repeat_last_n", "seed", "stop", "num_batch",
            "num_gpu", "mirostat", "mirostat_tau", "mirostat_eta",
            "tfs_z", "typical_p", "presence_penalty", "frequency_penalty",
        }
        for key in tuple(options):
            if key in option_names:
                ollama_options[key] = options.pop(key)
        if ollama_options:
            payload["options"] = ollama_options
        payload.update(options)

        async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=5.0)) as client:
            response = await client.post(f"{self.base_url}/api/chat", json=payload)
            response.raise_for_status()
            data = response.json()

        message = data.get("message") or {}
        content = message.get("content", "")
        if not isinstance(content, str):
            content = str(content)
        return ModelReply(content=content, model=str(data.get("model") or self.model))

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
