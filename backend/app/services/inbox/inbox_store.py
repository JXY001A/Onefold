"""通用消息盒子读写：owner 隔离、未读真源、SSE 游标。"""

from uuid import uuid4

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert

from ...models import InboxMessage, now
from ...db import SessionLocal


def _serialize(message: InboxMessage) -> dict:
    return {
        "id": message.id,
        "type": message.type,
        "title": message.title,
        "body": message.body,
        "payload": message.payload or {},
        "read_at": message.read_at.isoformat() if message.read_at else None,
        "seq": message.seq,
        "created_at": message.created_at.isoformat() if message.created_at else None,
    }


def publish(
    db,
    *,
    owner_key: str,
    owner_kind: str,
    type: str,
    title: str,
    body: str,
    payload: dict | None = None,
    dedupe_key: str | None = None,
) -> bool:
    """写入一条消息；与调用方业务写入共享事务。dedupe_key 幂等。"""
    stmt = pg_insert(InboxMessage).values(
        id=str(uuid4()),
        owner_key=owner_key,
        owner_kind=owner_kind,
        type=type,
        title=title[:128],
        body=body,
        payload=payload or {},
        dedupe_key=dedupe_key,
        read_at=None,
        created_at=now(),
    )
    if dedupe_key:
        stmt = stmt.on_conflict_do_nothing(
            index_elements=[InboxMessage.owner_key, InboxMessage.dedupe_key],
            index_where=InboxMessage.dedupe_key.is_not(None),
        )
    inserted = db.execute(stmt.returning(InboxMessage.id)).scalar_one_or_none()
    return inserted is not None


def list_messages(
    db,
    *,
    owner_key: str,
    limit: int = 30,
    before_seq: int | None = None,
    unread_only: bool = False,
) -> dict:
    query = select(InboxMessage).where(InboxMessage.owner_key == owner_key)
    if unread_only:
        query = query.where(InboxMessage.read_at.is_(None))
    if before_seq is not None:
        query = query.where(InboxMessage.seq < before_seq)
    rows = list(
        db.execute(
            query.order_by(InboxMessage.seq.desc()).limit(max(1, min(limit, 100)))
        ).scalars()
    )
    items = [_serialize(row) for row in rows]
    return {
        "items": items,
        "unread": unread_count(db, owner_key),
        "next_before": items[-1]["seq"] if len(items) >= limit else None,
    }


def unread_count(db, owner_key: str) -> int:
    return int(
        db.scalar(
            select(func.count(InboxMessage.id)).where(
                InboxMessage.owner_key == owner_key,
                InboxMessage.read_at.is_(None),
            )
        )
        or 0
    )


def unread_for_owner(owner_key: str) -> int:
    db = SessionLocal()
    try:
        return unread_count(db, owner_key)
    finally:
        db.close()


def mark_read(db, owner_key: str, ids: list[str]) -> int:
    if not ids:
        return 0
    result = db.execute(
        update(InboxMessage)
        .where(
            InboxMessage.owner_key == owner_key,
            InboxMessage.id.in_(ids),
            InboxMessage.read_at.is_(None),
        )
        .values(read_at=now())
    )
    db.commit()
    return int(result.rowcount or 0)


def mark_all_read(db, owner_key: str) -> int:
    result = db.execute(
        update(InboxMessage)
        .where(
            InboxMessage.owner_key == owner_key,
            InboxMessage.read_at.is_(None),
        )
        .values(read_at=now())
    )
    db.commit()
    return int(result.rowcount or 0)


def events_after(owner_key: str, after_seq: int, limit: int = 50) -> list[dict]:
    """SSE 专用：用短会话读取增量，不长期占用连接池。"""
    db = SessionLocal()
    try:
        rows = list(
            db.execute(
                select(InboxMessage)
                .where(
                    InboxMessage.owner_key == owner_key,
                    InboxMessage.seq > after_seq,
                )
                .order_by(InboxMessage.seq)
                .limit(max(1, min(limit, 200)))
            ).scalars()
        )
        return [_serialize(row) for row in rows]
    finally:
        db.close()
