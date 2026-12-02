import os
from dataclasses import dataclass
from pathlib import Path
from dotenv import load_dotenv

load_dotenv(dotenv_path=Path(__file__).resolve().parents[1] / ".env")

@dataclass(frozen=True)
class Settings:
    host: str = os.getenv("AURA_HOST", "127.0.0.1")
    port: int = int(os.getenv("AURA_PORT", "8000"))
    ollama_base_url: str = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
    ollama_model: str = os.getenv("OLLAMA_MODEL", "llama3:latest")
    ollama_embedding_model: str = os.getenv("OLLAMA_EMBEDDING_MODEL", "nomic-embed-text")
    database_url: str = os.getenv("DATABASE_URL", "")
    allowed_origins: tuple[str, ...] = tuple(
        item.strip() for item in os.getenv(
            "AURA_ALLOWED_ORIGINS",
            "http://localhost:5173,http://127.0.0.1:5173"
        ).split(",") if item.strip()
    )
    language: str = os.getenv("AURA_SYSTEM_LANGUAGE", "English")

settings = Settings()
