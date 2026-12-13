"""模型侧记忆增量台账：冻结快照之外的尾部变更。"""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from ...config import settings
from ...db import SessionLocal
from ...models import Conversation, MemoryUpdate, now


def append_memory_updates(
    db,
    *,
    owner_key: str,
    owner_kind: str,
    conversation_id: str,
    run_id: str,
    changes: list[dict],
) -> int:
    """与记忆写入同事务追加变更；run 级唯一键保证重试幂等。"""
    if not changes:
        return 0
    inserted = 0
    for change in changes:
        stmt = (
            pg_insert(MemoryUpdate)
            .values(
                id=str(uuid4()),
                owner_key=owner_key,
                owner_kind=owner_kind,
                conversation_id=conversation_id,
                run_id=run_id,
                memory_id=change.get("memory_id"),
                action=change.get("action") or "add",
                summary=change.get("summary") or "",
                created_at=now(),
            )
            .on_conflict_do_nothing(
                index_elements=[
                    MemoryUpdate.conversation_id,
                    MemoryUpdate.run_id,
                    MemoryUpdate.memory_id,
                    MemoryUpdate.action,
                ],
                index_where=MemoryUpdate.run_id.is_not(None),
            )
        )
        inserted += int(
            db.execute(stmt.returning(MemoryUpdate.id)).scalar_one_or_none() is not None
        )
    return inserted


def purge_old_memory_updates(days: int | None = None) -> int:
    """删除过期台账；游标保存的是 seq 上界，删除旧行不影响后续补齐。"""
    keep = days or settings.memory_delta_retention_days
    cutoff = datetime.now(timezone.utc) - timedelta(days=keep)
    db = SessionLocal()
    try:
        result = db.execute(delete(MemoryUpdate).where(MemoryUpdate.created_at < cutoff))
        db.commit()
        return int(result.rowcount or 0)
    finally:
        db.close()


def pending_memory_updates(
    conversation_id: str,
    owner_key: str,
    *,
    max_items: int | None = None,
    max_chars: int | None = None,
) -> tuple[str, int]:
    """返回未注入的台账文本和应推进到的 seq；异常由调用方降级。"""
    limit = max_items or settings.memory_delta_max_items
    char_limit = max_chars or settings.memory_delta_max_chars
    db = SessionLocal()
    try:
        conv = db.get(Conversation, conversation_id)
        if conv is None or conv.owner_key != owner_key:
            return "", 0
        after = int(conv.memory_updates_seen_seq or 0)
        rows = list(
            db.execute(
                select(MemoryUpdate)
                .where(
                    MemoryUpdate.conversation_id == conversation_id,
                    MemoryUpdate.owner_key == owner_key,
                    MemoryUpdate.seq > after,
                )
                .order_by(MemoryUpdate.seq.desc())
                .limit(100)
            ).scalars()
        )
        if not rows:
            return "", after
        highest = int(rows[0].seq)
        total = int(
            db.scalar(
                select(func.count(MemoryUpdate.id)).where(
                    MemoryUpdate.conversation_id == conversation_id,
                    MemoryUpdate.owner_key == owner_key,
                    MemoryUpdate.seq > after,
                )
            )
            or 0
        )
        selected = list(reversed(rows[:limit]))
        lines = [row.summary for row in selected if row.summary]
        while len(lines) > 1 and sum(len(line) + 1 for line in lines) > char_limit:
            lines.pop(0)
        omitted = max(0, total - len(lines))
        if omitted:
            lines.insert(0, f"（另有 {omitted} 条较早变更未展示，需要时可调用 memory_search）")
        return "\n".join(lines), highest
    finally:
        db.close()


def advance_memory_cursor(conversation_id: str, owner_key: str, seq: int) -> None:
    if seq <= 0:
        return
    db = SessionLocal()
    try:
        db.execute(
            update(Conversation)
            .where(
                Conversation.id == conversation_id,
                Conversation.owner_key == owner_key,
                Conversation.memory_updates_seen_seq < seq,
            )
            .values(memory_updates_seen_seq=seq)
        )
        db.commit()
    finally:
        db.close()
