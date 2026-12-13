"""记忆增量台账：冻结快照不变、尾部注入、游标只推进。"""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import select

from app.agent.context.context import build_messages
from app.db import SessionLocal
from app.models import Conversation, MemoryItem, MemoryUpdate
from app.services.memory import (
    advance_memory_cursor,
    append_memory_updates,
    apply_extraction,
    pending_memory_updates,
    purge_old_memory_updates,
)
from tests.conftest import cleanup_owner


def test_memory_delta_keeps_snapshot_and_advances_cursor():
    owner = f"guest:delta-{uuid4().hex[:8]}"
    conversation_id = str(uuid4())
    with SessionLocal() as db:
        db.add(Conversation(id=conversation_id, owner_key=owner, memory_snapshot="冻结的快照"))
        db.commit()
    try:
        stats = apply_extraction(
            owner,
            "run-delta",
            [{"category": "preference", "key": "units", "value": "公制", "text": "偏好：公制单位"}],
            [],
            conversation_id=conversation_id,
            job_id="job-delta",
        )
        assert stats["added"] == 1

        with SessionLocal() as db:
            conv = db.get(Conversation, conversation_id)
            assert conv.memory_snapshot == "冻结的快照"
            assert conv.memory_updates_seen_seq == 0
            memory_id = db.scalar(select(MemoryItem.id).where(MemoryItem.owner_key == owner))

        text, seq = pending_memory_updates(conversation_id, owner)
        assert "偏好：公制单位" in text
        assert seq > 0
        assert pending_memory_updates(conversation_id, f"guest:other-{uuid4().hex[:8]}") == ("", 0)

        with SessionLocal() as db:
            dup = append_memory_updates(
                db,
                owner_key=owner,
                owner_kind="guest",
                conversation_id=conversation_id,
                run_id="run-delta",
                changes=[{"memory_id": memory_id, "action": "add", "summary": "重复"}],
            )
            db.commit()
            assert dup == 0

        advance_memory_cursor(conversation_id, owner, seq)
        with SessionLocal() as db:
            conv = db.get(Conversation, conversation_id)
            assert conv.memory_snapshot == "冻结的快照"
            assert conv.memory_updates_seen_seq == seq
        assert pending_memory_updates(conversation_id, owner) == ("", seq)

        old_id = str(uuid4())
        with SessionLocal() as db:
            db.add(MemoryUpdate(
                id=old_id,
                owner_key=owner,
                owner_kind="guest",
                conversation_id=conversation_id,
                action="add",
                summary="过期台账",
                created_at=datetime.now(timezone.utc) - timedelta(days=31),
            ))
            db.commit()
        assert purge_old_memory_updates(30) >= 1
        with SessionLocal() as db:
            assert db.get(MemoryUpdate, old_id) is None
    finally:
        cleanup_owner(owner)
        with SessionLocal() as db:
            conv = db.get(Conversation, conversation_id)
            if conv is not None:
                db.delete(conv)
                db.commit()


def test_memory_delta_note_sits_between_documents_and_query():
    messages = build_messages(
        "当前问题",
        rag_chunks=[{"id": "c1", "text": "文档", "filename": "a.pdf", "page": 1}],
        memory_text="旧记忆",
        memory_delta_text="新增记忆",
    )
    kinds = [m.get("_kind") for m in messages if m.get("_note")]
    assert kinds == ["user_memory", "document_refs", "memory_update"]
    assert messages[-1] == {"role": "user", "content": "当前问题"}
