"""Durable agent task store. PostgreSQL is preferred; SQLite is a local fallback."""
from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator
from uuid import uuid4

_DB = Path(__file__).resolve().parents[1] / "aura_tasks.sqlite3"


def _database_url() -> str:
    return os.getenv("DATABASE_URL", "").strip()


@contextmanager
def _db() -> Iterator[object]:
    url = _database_url()
    if url:
        try:
            import psycopg
        except ImportError as exc:
            raise RuntimeError("PostgreSQL task storage requires psycopg.") from exc
        conn = psycopg.connect(url, connect_timeout=5)
        try:
            with conn:
                conn.execute("""
                    CREATE TABLE IF NOT EXISTS agent_tasks (
                        id TEXT PRIMARY KEY,
                        session_id VARCHAR(120) NOT NULL,
                        goal TEXT NOT NULL,
                        status VARCHAR(24) NOT NULL,
                        plan JSONB NOT NULL DEFAULT '[]'::jsonb,
                        result TEXT NOT NULL DEFAULT '',
                        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                    )
                """)
                conn.execute("""CREATE INDEX IF NOT EXISTS agent_tasks_session_idx
                                ON agent_tasks(session_id, updated_at DESC)""")
                yield conn
        finally:
            conn.close()
        return

    conn = sqlite3.connect(_DB, timeout=10)
    conn.row_factory = sqlite3.Row
    try:
        with conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS agent_tasks (
                    id TEXT PRIMARY KEY, session_id TEXT NOT NULL, goal TEXT NOT NULL,
                    status TEXT NOT NULL, plan TEXT NOT NULL DEFAULT '[]',
                    result TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
                )
            """)
            conn.execute("CREATE INDEX IF NOT EXISTS agent_tasks_session_idx ON agent_tasks(session_id, updated_at DESC)")
            yield conn
    finally:
        conn.close()


def create_task(session_id: str, goal: str) -> dict:
    task_id = str(uuid4())
    now = datetime.now(timezone.utc).isoformat()
    with _db() as db:
        if _database_url():
            row = db.execute(
                """INSERT INTO agent_tasks(id,session_id,goal,status,plan,result)
                   VALUES(%s,%s,%s,'queued','[]'::jsonb,'') RETURNING id,session_id,goal,status,plan,result,created_at,updated_at""",
                (task_id, session_id, goal),
            ).fetchone()
            return _pg_row(row)
        db.execute(
            "INSERT INTO agent_tasks VALUES(?,?,?,?,?,?,?,?)",
            (task_id, session_id, goal, "queued", "[]", "", now, now),
        )
    return get_task(session_id, task_id)


def _pg_row(row) -> dict:
    return {
        "id": row[0], "session_id": row[1], "goal": row[2], "status": row[3],
        "plan": row[4] if isinstance(row[4], list) else json.loads(row[4] or "[]"),
        "result": row[5], "created_at": row[6].isoformat(), "updated_at": row[7].isoformat(),
    }


def get_task(session_id: str, task_id: str) -> dict | None:
    with _db() as db:
        if _database_url():
            row = db.execute(
                "SELECT id,session_id,goal,status,plan,result,created_at,updated_at FROM agent_tasks WHERE session_id=%s AND id=%s",
                (session_id, task_id),
            ).fetchone()
            return _pg_row(row) if row else None
        row = db.execute(
            "SELECT * FROM agent_tasks WHERE session_id=? AND id=?", (session_id, task_id)
        ).fetchone()
        if not row:
            return None
        item = dict(row)
        item["plan"] = json.loads(item["plan"])
        return item


def list_tasks(session_id: str, limit: int = 30) -> list[dict]:
    safe_limit = max(1, min(int(limit), 100))
    with _db() as db:
        if _database_url():
            rows = db.execute(
                """SELECT id,session_id,goal,status,plan,result,created_at,updated_at
                   FROM agent_tasks WHERE session_id=%s ORDER BY updated_at DESC LIMIT %s""",
                (session_id, safe_limit),
            ).fetchall()
            return [_pg_row(row) for row in rows]
        rows = db.execute(
            "SELECT * FROM agent_tasks WHERE session_id=? ORDER BY updated_at DESC LIMIT ?",
            (session_id, safe_limit),
        ).fetchall()
        items = []
        for row in rows:
            item = dict(row)
            item["plan"] = json.loads(item["plan"])
            items.append(item)
        return items


def update_task(session_id: str, task_id: str, *, status: str | None = None,
                plan: list | None = None, result: str | None = None) -> dict | None:
    allowed = {"queued", "planning", "running", "waiting_approval", "completed", "failed", "cancelled"}
    if status is not None and status not in allowed:
        raise ValueError("Invalid task status.")
    now = datetime.now(timezone.utc).isoformat()
    with _db() as db:
        if _database_url():
            row = db.execute(
                """UPDATE agent_tasks SET
                     status=COALESCE(%s,status),
                     plan=COALESCE(%s::jsonb,plan),
                     result=COALESCE(%s,result),
                     updated_at=NOW()
                   WHERE session_id=%s AND id=%s
                   RETURNING id,session_id,goal,status,plan,result,created_at,updated_at""",
                (status, json.dumps(plan) if plan is not None else None, result, session_id, task_id),
            ).fetchone()
            return _pg_row(row) if row else None
        current = db.execute(
            "SELECT * FROM agent_tasks WHERE session_id=? AND id=?", (session_id, task_id)
        ).fetchone()
        if not current:
            return None
        db.execute(
            """UPDATE agent_tasks SET status=?, plan=?, result=?, updated_at=?
               WHERE session_id=? AND id=?""",
            (status or current["status"], json.dumps(plan) if plan is not None else current["plan"],
             result if result is not None else current["result"], now, session_id, task_id),
        )
    return get_task(session_id, task_id)


def recover_interrupted_tasks() -> int:
    """Mark abandoned in-flight tasks resumable after a backend restart."""
    with _db() as db:
        if _database_url():
            cur = db.execute(
                """UPDATE agent_tasks SET status='queued', updated_at=NOW(),
                   result=CASE WHEN result='' THEN 'Recovered after backend restart.' ELSE result END
                   WHERE status IN ('planning','running')"""
            )
            return cur.rowcount
        cur = db.execute(
            """UPDATE agent_tasks SET status='queued', updated_at=?,
               result=CASE WHEN result='' THEN 'Recovered after backend restart.' ELSE result END
               WHERE status IN ('planning','running')""",
            (datetime.now(timezone.utc).isoformat(),),
        )
        return cur.rowcount
