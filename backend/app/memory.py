"""Persistent companion memory: PostgreSQL/pgvector in production, SQLite for isolated tests."""
from __future__ import annotations

import json
import math
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from typing import Iterator

_DB = Path(__file__).resolve().parents[1] / "aura_memory.sqlite3"
_LOCK = Lock()
_PG_SCHEMA_LOCK = Lock()
_PG_SCHEMA_READY = False


def _database_url() -> str:
    # Tests patch _DB to a temporary file and must stay isolated from a developer database.
    default_db = Path(__file__).resolve().parents[1] / "aura_memory.sqlite3"
    return os.getenv("DATABASE_URL", "").strip() if _DB == default_db else ""


@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    """SQLite connection used by unit tests and explicit local fallback."""
    connection = sqlite3.connect(_DB, timeout=10)
    connection.row_factory = sqlite3.Row
    try:
        connection.execute(
            """CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'fact',
                importance REAL NOT NULL DEFAULT 0.7,
                embedding TEXT,
                UNIQUE(session_id, content)
            )"""
        )
        columns = {row["name"] for row in connection.execute("PRAGMA table_info(memories)")}
        if "category" not in columns:
            connection.execute("ALTER TABLE memories ADD COLUMN category TEXT NOT NULL DEFAULT 'fact'")
        if "importance" not in columns:
            connection.execute("ALTER TABLE memories ADD COLUMN importance REAL NOT NULL DEFAULT 0.7")
        if "embedding" not in columns:
            connection.execute("ALTER TABLE memories ADD COLUMN embedding TEXT")
        with connection:
            yield connection
    finally:
        connection.close()


@contextmanager
def _pg_connect():
    global _PG_SCHEMA_READY
    url = _database_url()
    if not url:
        raise RuntimeError("DATABASE_URL is not configured.")
    try:
        import psycopg
        from pgvector.psycopg import register_vector
    except ImportError as exc:
        raise RuntimeError("Install backend requirements to enable PostgreSQL/pgvector.") from exc
    connection = psycopg.connect(url, connect_timeout=5)
    try:
        if not _PG_SCHEMA_READY:
            with _PG_SCHEMA_LOCK:
                if not _PG_SCHEMA_READY:
                    with connection:
                        connection.execute("CREATE EXTENSION IF NOT EXISTS vector")
                        connection.execute(
                            """CREATE TABLE IF NOT EXISTS memories (
                                id BIGSERIAL PRIMARY KEY,
                                session_id VARCHAR(120) NOT NULL,
                                content TEXT NOT NULL,
                                category VARCHAR(40) NOT NULL DEFAULT 'fact',
                                importance REAL NOT NULL DEFAULT 0.7,
                                embedding vector(768),
                                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                                UNIQUE(session_id, content)
                            )"""
                        )
                        connection.execute(
                            """CREATE INDEX IF NOT EXISTS memories_session_created_idx
                               ON memories(session_id, created_at DESC)"""
                        )
                        connection.execute(
                            """CREATE INDEX IF NOT EXISTS memories_embedding_hnsw_idx
                               ON memories USING hnsw (embedding vector_cosine_ops)
                               WHERE embedding IS NOT NULL"""
                        )
                    _PG_SCHEMA_READY = True
        register_vector(connection)
        with connection:
            yield connection
    finally:
        connection.close()


def database_status() -> dict:
    if _database_url():
        with _pg_connect() as db:
            db.execute("SELECT 1")
        return {"engine": "postgresql", "vector_search": True, "connected": True}
    with _LOCK, _connect() as db:
        db.execute("SELECT 1")
    return {"engine": "sqlite-fallback", "vector_search": False, "connected": True}


def list_memories(session_id: str, limit: int = 30) -> list[dict]:
    safe_limit = max(1, min(int(limit), 100))
    with _LOCK:
        if _database_url():
            with _pg_connect() as db:
                rows = db.execute(
                    """SELECT id, content, created_at, category, importance
                       FROM memories WHERE session_id=%s ORDER BY created_at DESC LIMIT %s""",
                    (session_id, safe_limit),
                ).fetchall()
                return [
                    {"id": row[0], "content": row[1],
                     "created_at": row[2].isoformat(), "category": row[3],
                     "importance": row[4]}
                    for row in rows
                ]
        with _connect() as db:
            rows = db.execute(
                """SELECT id, content, created_at, category, importance
                   FROM memories WHERE session_id=? ORDER BY id DESC LIMIT ?""",
                (session_id, safe_limit),
            ).fetchall()
            return [dict(row) for row in rows]


def add_memory(
    session_id: str,
    content: str,
    category: str = "fact",
    importance: float = 0.7,
    embedding: list[float] | None = None,
) -> dict:
    value = " ".join(content.split()).strip()
    if not session_id or len(session_id) > 120:
        raise ValueError("Session ID must contain 1 to 120 characters.")
    if not value or len(value) > 1200:
        raise ValueError("Memory must contain 1 to 1200 characters.")
    category_value = category[:40].strip().lower() or "fact"
    importance_value = max(0.0, min(float(importance), 1.0))
    created = datetime.now(timezone.utc).isoformat()
    with _LOCK:
        if _database_url():
            with _pg_connect() as db:
                if category_value == "identity":
                    db.execute("DELETE FROM memories WHERE session_id=%s AND category=%s AND content<>%s", (session_id, category_value, value))
                row = db.execute(
                    """INSERT INTO memories(session_id, content, category, importance, embedding)
                       VALUES (%s, %s, %s, %s, %s)
                       ON CONFLICT(session_id, content) DO UPDATE SET
                         category=EXCLUDED.category,
                         importance=GREATEST(memories.importance, EXCLUDED.importance),
                         embedding=COALESCE(EXCLUDED.embedding, memories.embedding),
                         updated_at=NOW()
                       RETURNING id, content, created_at, category, importance""",
                    (session_id, value, category_value, importance_value, embedding),
                ).fetchone()
                return {"id": row[0], "content": row[1], "created_at": row[2].isoformat(),
                        "category": row[3], "importance": row[4]}
        with _connect() as db:
            if category_value == "identity":
                db.execute("DELETE FROM memories WHERE session_id=? AND category=? AND content<>?", (session_id, category_value, value))
            db.execute(
                """INSERT INTO memories(session_id, content, created_at, category, importance, embedding)
                   VALUES(?,?,?,?,?,?)
                   ON CONFLICT(session_id, content) DO UPDATE SET
                     category=excluded.category,
                     importance=MAX(memories.importance, excluded.importance),
                     embedding=COALESCE(excluded.embedding, memories.embedding)""",
                (session_id, value, created, category_value, importance_value,
                 json.dumps(embedding) if embedding is not None else None),
            )
            row = db.execute(
                """SELECT id, content, created_at, category, importance
                   FROM memories WHERE session_id=? AND content=?""",
                (session_id, value),
            ).fetchone()
            return dict(row)


def search_memories(
    session_id: str,
    embedding: list[float] | None,
    limit: int = 8,
    min_importance: float = 0.15,
) -> list[dict]:
    safe_limit = max(1, min(int(limit), 20))
    with _LOCK:
        if _database_url():
            with _pg_connect() as db:
                if embedding is not None:
                    rows = db.execute(
                        """SELECT id, content, created_at, category, importance,
                                  1 - (embedding <=> %s::vector) AS similarity
                           FROM memories WHERE session_id=%s AND embedding IS NOT NULL
                             AND importance >= %s
                           ORDER BY embedding <=> %s::vector LIMIT %s""",
                        (embedding, session_id, min_importance, embedding, safe_limit),
                    ).fetchall()
                else:
                    rows = db.execute(
                        """SELECT id, content, created_at, category, importance, NULL
                           FROM memories WHERE session_id=%s AND importance >= %s
                           ORDER BY importance DESC, created_at DESC LIMIT %s""",
                        (session_id, min_importance, safe_limit),
                    ).fetchall()
                return [
                    {"id": row[0], "content": row[1], "created_at": row[2].isoformat(),
                     "category": row[3], "importance": row[4], "similarity": row[5]}
                    for row in rows
                ]
        with _connect() as db:
            rows = db.execute(
                """SELECT id, content, created_at, category, importance, embedding
                   FROM memories WHERE session_id=? AND importance>=?""",
                (session_id, min_importance),
            ).fetchall()
            if embedding is None:
                ranked = sorted(rows, key=lambda row: (row["importance"], row["id"]), reverse=True)
            else:
                def cosine(raw: str | None) -> float:
                    if not raw:
                        return -1.0
                    vector = json.loads(raw)
                    dot = sum(a * b for a, b in zip(embedding, vector))
                    norm_a = math.sqrt(sum(a * a for a in embedding))
                    norm_b = math.sqrt(sum(b * b for b in vector))
                    return dot / (norm_a * norm_b) if norm_a and norm_b else -1.0
                ranked = sorted(rows, key=lambda row: cosine(row["embedding"]), reverse=True)
            return [
                {"id": row["id"], "content": row["content"], "created_at": row["created_at"],
                 "category": row["category"], "importance": row["importance"]}
                for row in ranked[:safe_limit]
            ]


def delete_memory(session_id: str, memory_id: int) -> bool:
    with _LOCK:
        if _database_url():
            with _pg_connect() as db:
                cursor = db.execute(
                    "DELETE FROM memories WHERE session_id=%s AND id=%s",
                    (session_id, memory_id),
                )
                return cursor.rowcount > 0
        with _connect() as db:
            cursor = db.execute(
                "DELETE FROM memories WHERE session_id=? AND id=?",
                (session_id, memory_id),
            )
            return cursor.rowcount > 0


def clear_memories(session_id: str) -> int:
    with _LOCK:
        if _database_url():
            with _pg_connect() as db:
                cursor = db.execute("DELETE FROM memories WHERE session_id=%s", (session_id,))
                return cursor.rowcount
        with _connect() as db:
            cursor = db.execute("DELETE FROM memories WHERE session_id=?", (session_id,))
            return cursor.rowcount
