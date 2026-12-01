"""Small local SQLite memory store for explicit user-approved companion memories."""
from __future__ import annotations

import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from threading import Lock
from typing import Iterator

_DB = Path(__file__).resolve().parents[1] / "aura_memory.sqlite3"
_LOCK = Lock()


@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    """Yield a transaction-scoped connection and always close its handle."""
    connection = sqlite3.connect(_DB, timeout=10)
    connection.row_factory = sqlite3.Row
    try:
        connection.execute(
            """CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL,
                UNIQUE(session_id, content)
            )"""
        )
        with connection:
            yield connection
    finally:
        connection.close()


def list_memories(session_id: str, limit: int = 30) -> list[dict]:
    safe_limit = max(1, min(int(limit), 100))
    with _LOCK, _connect() as db:
        rows = db.execute(
            "SELECT id, content, created_at FROM memories WHERE session_id=? ORDER BY id DESC LIMIT ?",
            (session_id, safe_limit),
        ).fetchall()
        return [dict(row) for row in rows]


def add_memory(session_id: str, content: str) -> dict:
    value = " ".join(content.split()).strip()
    if not session_id or len(session_id) > 120:
        raise ValueError("Session ID must contain 1 to 120 characters.")
    if not value or len(value) > 500:
        raise ValueError("Memory must contain 1 to 500 characters.")
    created = datetime.now(timezone.utc).isoformat()
    with _LOCK, _connect() as db:
        db.execute(
            "INSERT OR IGNORE INTO memories(session_id, content, created_at) VALUES(?,?,?)",
            (session_id, value, created),
        )
        row = db.execute(
            "SELECT id, content, created_at FROM memories WHERE session_id=? AND content=?",
            (session_id, value),
        ).fetchone()
        return dict(row)


def delete_memory(session_id: str, memory_id: int) -> bool:
    with _LOCK, _connect() as db:
        cursor = db.execute(
            "DELETE FROM memories WHERE session_id=? AND id=?",
            (session_id, memory_id),
        )
        return cursor.rowcount > 0


def clear_memories(session_id: str) -> int:
    with _LOCK, _connect() as db:
        cursor = db.execute("DELETE FROM memories WHERE session_id=?", (session_id,))
        return cursor.rowcount
