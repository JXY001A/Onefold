"""历史消息携带 run/turn 元数据，供前端轮次锚点定位。"""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from sqlalchemy import delete

from app.db import SessionLocal
from app.models import Conversation, Message, Run
from app.services.history.message_reader import load_conversation_messages
from app.services.runs.run_store import create_run


def test_messages_include_turn_metadata_and_keep_complete_turns():
    conv_id = str(uuid4())
    older_run = str(uuid4())
    run_id = str(uuid4())
    owner = "user:turn-test"
    base = datetime.now(timezone.utc)
    with SessionLocal() as db:
        db.add(Conversation(id=conv_id, owner_key=owner, title="轮次测试"))
        db.add(Run(id=older_run, owner_key=owner, conversation_id=conv_id, turn_no=2))
        db.add(Run(id=run_id, owner_key=owner, conversation_id=conv_id, turn_no=3))
        db.add(Message(id=str(uuid4()), run_id=older_run, role="user", content="旧问题", seq=1, created_at=base))
        db.add(Message(id=str(uuid4()), run_id=older_run, role="assistant", content="旧回答", seq=2, created_at=base))
        db.add(Message(id=str(uuid4()), run_id=run_id, role="user", content="问题", seq=1, created_at=base + timedelta(minutes=1)))
        db.add(Message(id=str(uuid4()), run_id=run_id, role="assistant", content="回答", seq=2, created_at=base + timedelta(minutes=1)))
        db.commit()

    created_run_id = None
    try:
        rows = load_conversation_messages(conv_id)
        assert len(rows) == 4
        assert rows[0]["turn_no"] == 2 and rows[1]["turn_no"] == 2
        assert rows[2]["run_id"] == run_id and rows[2]["turn_no"] == 3

        # 截断位置落在旧轮次中间时丢弃半轮，避免首个锚点缺少用户消息
        trimmed = load_conversation_messages(conv_id, limit=3)
        assert len(trimmed) == 2
        assert trimmed[0]["role"] == "user" and trimmed[0]["turn_no"] == 3

        created_run_id, turn_no = create_run(None, conv_id, owner_key=owner)
        assert turn_no == 4
    finally:
        with SessionLocal() as db:
            run_ids = [older_run, run_id] + ([created_run_id] if created_run_id else [])
            db.execute(delete(Message).where(Message.run_id.in_(run_ids)))
            db.execute(delete(Run).where(Run.id.in_(run_ids)))
            db.execute(delete(Conversation).where(Conversation.id == conv_id))
            db.commit()
