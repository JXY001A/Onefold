"""上下文快照读写：写入失败不影响聊天，读取只返回归属明确的 Run。"""

import json
import logging
from uuid import uuid4

from sqlalchemy import select

from ...db import SessionLocal
from ...models import ContextSnapshot, Run, as_utc
from .context_view import assistant_category, merge_category, normalize_payload

logger = logging.getLogger(__name__)
MAX_STEPS = 12
CATEGORY_ORDER = (
    "system", "tools", "history", "memory", "rag",
    "skill", "status", "current_query", "tool_results",
)


def _model_of(run: Run) -> str:
    try:
        spec = json.loads(run.spec_json or "{}")
        return str(spec.get("model") or "")
    except ValueError:
        return ""


def save_context_snapshots(run_id: str, steps: list[dict] | None) -> None:
    """批量写入；任何异常只记录，不影响已完成的一轮对话。"""
    if not steps:
        return
    db = SessionLocal()
    try:
        run = db.get(Run, run_id)
        if run is None or not run.conversation_id:
            return
        rows = []
        seen: set[int] = set()
        for payload in steps[:MAX_STEPS]:
            try:
                step_no = int(payload.get("step"))
            except (TypeError, ValueError):
                continue
            if step_no in seen:
                continue
            seen.add(step_no)
            usage = payload.get("usage") or {}
            raw = json.dumps(payload, ensure_ascii=False)
            rows.append(
                ContextSnapshot(
                    id=str(uuid4()),
                    run_id=run_id,
                    conversation_id=run.conversation_id,
                    owner_key=run.owner_key or "",
                    turn_no=run.turn_no,
                    step_no=step_no,
                    model=_model_of(run),
                    tokens_in=int(usage.get("prompt_tokens") or 0),
                    tokens_out=int(usage.get("completion_tokens") or 0),
                    cache_hit_tokens=usage.get("cache_hit_tokens"),
                    cache_miss_tokens=usage.get("cache_miss_tokens"),
                    estimated=bool(usage.get("estimated")),
                    payload_version=int(payload.get("version") or 1),
                    payload_json=payload,
                    size_bytes=len(raw.encode("utf-8")),
                    truncated=bool(payload.get("truncated")),
                )
            )
        if rows:
            db.add_all(rows)
            db.commit()
    except Exception:
        db.rollback()
        logger.exception("save context snapshots failed: run=%s", run_id)
    finally:
        db.close()


def recent_runs(db, conversation_id: str, limit: int = 10) -> list[dict]:
    """会话最近 Run 摘要；用每轮最后一个 step 代表该轮上下文。"""
    runs = list(
        db.execute(
            select(Run)
            .where(Run.conversation_id == conversation_id)
            .order_by(Run.turn_no.desc())
            .limit(limit)
        ).scalars()
    )
    if not runs:
        return []
    snapshots = list(
        db.execute(
            select(ContextSnapshot)
            .where(ContextSnapshot.run_id.in_([run.id for run in runs]))
            .order_by(ContextSnapshot.run_id, ContextSnapshot.step_no)
        ).scalars()
    )
    grouped: dict[str, list[ContextSnapshot]] = {}
    for snapshot in snapshots:
        grouped.setdefault(snapshot.run_id, []).append(snapshot)
    result = []
    for run in runs:
        rows = grouped.get(run.id, [])
        last = rows[-1] if rows else None
        categories = []
        if last is not None:
            payload = normalize_payload(last.payload_json, db)
            categories = [
                {
                    "key": str(category.get("key") or "overhead"),
                    "label": category.get("label") or category.get("key") or "overhead",
                    "tokens": int(category.get("tokens") or 0),
                }
                for category in payload.get("categories") or []
            ]
            assistant = assistant_category(db, run.id)
            if assistant:
                wrapped = {"categories": categories}
                merge_category(wrapped, {
                    "key": assistant["key"],
                    "label": assistant["label"],
                    "tokens": assistant["tokens"],
                    "items": [],
                })
                categories = wrapped["categories"]
        duration_ms = None
        if run.started_at and run.ended_at:
            duration_ms = int((as_utc(run.ended_at) - as_utc(run.started_at)).total_seconds() * 1000)
        result.append({
            "run_id": run.id,
            "turn_no": run.turn_no,
            "started_at": run.started_at.isoformat() if run.started_at else None,
            "model": _model_of(run),
            "tokens_in": run.tokens_in,
            "context_tokens": last.tokens_in if last else 0,
            "steps": len(rows),
            "duration_ms": duration_ms,
            "categories": categories,
            "has_snapshot": bool(rows),
        })
    return result


def load_snapshots(db, run_id: str) -> list[ContextSnapshot]:
    return list(
        db.execute(
            select(ContextSnapshot)
            .where(ContextSnapshot.run_id == run_id)
            .order_by(ContextSnapshot.step_no)
        ).scalars()
    )
