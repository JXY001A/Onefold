"""Lab 读模型：访问控制、Run 摘要与详情。

这里只读数据库，不触发模型/worker；所有缺失字段都显式降级。
"""

import json

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from ...models import Conversation, Message, Run, Trace, as_utc

ANSWER_MAX = 500
QUESTION_MAX = 200


def run_owner_key(db: Session, run: Run) -> str | None:
    """新 Run 用冗余 owner_key；旧 Run 回退到 conversations。"""
    if run.owner_key:
        return run.owner_key
    if not run.conversation_id:
        return None
    return db.scalar(
        select(Conversation.owner_key).where(Conversation.id == run.conversation_id)
    )


def can_view(db: Session, run: Run, owner_key: str, view_all: bool) -> bool:
    return view_all or run_owner_key(db, run) == owner_key


def spec_of(run: Run) -> dict:
    if not run.spec_json:
        return {}
    try:
        value = json.loads(run.spec_json)
        return value if isinstance(value, dict) else {}
    except ValueError:
        return {}


def _question(db: Session, run_id: str) -> str:
    text = db.scalar(
        select(Message.content)
        .where(Message.run_id == run_id, Message.role == "user")
        .order_by(Message.seq)
        .limit(1)
    )
    return (text or "")[:QUESTION_MAX]


def _citation_items(db: Session, run_id: str) -> list[dict]:
    raw = db.scalar(
        select(Message.citations_json)
        .where(Message.run_id == run_id, Message.citations_json.is_not(None))
        .order_by(Message.seq.desc())
        .limit(1)
    )
    if not raw:
        return []
    try:
        value = json.loads(raw)
        return value if isinstance(value, list) else []
    except ValueError:
        return []


def _duration_ms(run: Run) -> int | None:
    if not run.started_at or not run.ended_at:
        return None
    return int((as_utc(run.ended_at) - as_utc(run.started_at)).total_seconds() * 1000)


def _plan(run: Run) -> dict | None:
    if not run.plan_json:
        return None
    try:
        value = json.loads(run.plan_json)
        return value if isinstance(value, dict) else None
    except ValueError:
        return None


def run_summary(db: Session, run: Run) -> dict:
    spec = spec_of(run)
    citations = _citation_items(db, run.id)
    trace_steps = db.scalar(select(func.count(Trace.id)).where(Trace.run_id == run.id)) or 0
    return {
        "id": run.id,
        "task_hash": run.task_hash,
        "question": _question(db, run.id),
        "spec_preset": run.spec_preset,
        "model": spec.get("model"),
        "status": run.status,
        "plan_status": run.plan_status,
        "started_at": run.started_at.isoformat() if run.started_at else None,
        "ended_at": run.ended_at.isoformat() if run.ended_at else None,
        "duration_ms": _duration_ms(run),
        "tokens_in": run.tokens_in,
        "tokens_out": run.tokens_out,
        "cost": run.cost,
        "pricing_version": run.pricing_version,
        "usage_estimated": bool(run.usage_estimated),
        "citations": len(citations),
        "trace_steps": int(trace_steps),
    }


def list_runs(
    db: Session,
    *,
    owner_key: str,
    view_all: bool,
    task_hash: str | None = None,
    limit: int = 20,
) -> list[dict]:
    stmt = select(Run).order_by(Run.started_at.desc()).limit(max(1, min(limit, 50)))
    if task_hash:
        stmt = stmt.where(Run.task_hash == task_hash)
    if not view_all:
        stmt = stmt.outerjoin(Conversation, Run.conversation_id == Conversation.id).where(
            or_(
                Run.owner_key == owner_key,
                and_(Run.owner_key.is_(None), Conversation.owner_key == owner_key),
            )
        )
    return [run_summary(db, run) for run in db.execute(stmt).scalars()]


def _trace_rows(db: Session, run_id: str, full: bool) -> list[dict]:
    rows = db.execute(
        select(Trace)
        .where(Trace.run_id == run_id, Trace.visibility.in_(("owner", "public")))
        .order_by(Trace.step, Trace.created_at)
    ).scalars()
    out: list[dict] = []
    for row in rows:
        meta: dict = {}
        if row.meta_json:
            try:
                parsed = json.loads(row.meta_json)
                meta = parsed if isinstance(parsed, dict) else {}
            except ValueError:
                meta = {}
        if not full and row.kind == "tool":
            meta.pop("args", None)
        out.append(
            {
                "step": row.step,
                "kind": row.kind,
                "name": row.name,
                "started_at": row.started_at.isoformat() if row.started_at else None,
                "elapsed_ms": row.elapsed_ms,
                "tokens_in": row.tokens_in,
                "tokens_out": row.tokens_out,
                "cost": row.cost,
                "error": row.error,
                "meta": meta,
            }
        )
    return out


def _answer(db: Session, run_id: str) -> str:
    text = db.scalar(
        select(Message.content)
        .where(Message.run_id == run_id, Message.role == "assistant", Message.tool_calls_json.is_(None))
        .order_by(Message.seq.desc())
        .limit(1)
    )
    return (text or "")[:ANSWER_MAX]


def run_detail(db: Session, run: Run, *, full: bool) -> dict:
    return {
        "run": run_summary(db, run),
        "spec": spec_of(run),
        "trace": _trace_rows(db, run.id, full),
        "citations": _citation_items(db, run.id),
        "plan": _plan(run),
        "answer": _answer(db, run.id),
    }


def owned_run(db: Session, run_id: str, *, owner_key: str, view_all: bool) -> Run | None:
    run = db.get(Run, run_id)
    if run is None or not can_view(db, run, owner_key, view_all):
        return None
    return run
