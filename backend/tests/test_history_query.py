"""历史压缩后仍能按轮次/关键词读回原始消息。"""

from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import delete, select

from app.agent.tools.history_tool import run_read_history
from app.config import settings
from app.db import SessionLocal
from app.models import ContextSnapshot, Conversation, ConversationSummary, Message, Run
from app.services.history.history_compaction import maybe_compact_history
from app.services.history.history_query import read_history


def _seed(owner: str, turns: int = 3) -> tuple[str, list[str]]:
    conv_id = str(uuid4())
    run_ids = [str(uuid4()) for _ in range(turns)]
    with SessionLocal() as db:
        db.add(Conversation(id=conv_id, owner_key=owner, title="测试会话"))
        for index, run_id in enumerate(run_ids, 1):
            db.add(Run(id=run_id, owner_key=owner, conversation_id=conv_id, turn_no=index))
            db.add(Message(id=str(uuid4()), run_id=run_id, role="user", content=f"第{index}轮问题", seq=1))
            db.add(Message(id=str(uuid4()), run_id=run_id, role="assistant", content=f"第{index}轮回答", seq=2))
        db.commit()
    return conv_id, run_ids


def _cleanup(conv_id: str, run_ids: list[str]) -> None:
    with SessionLocal() as db:
        db.execute(delete(ContextSnapshot).where(ContextSnapshot.conversation_id == conv_id))
        db.execute(delete(ConversationSummary).where(ConversationSummary.conversation_id == conv_id))
        db.execute(delete(Message).where(Message.run_id.in_(run_ids)))
        db.execute(delete(Run).where(Run.id.in_(run_ids)))
        db.execute(delete(Conversation).where(Conversation.id == conv_id))
        db.commit()


@pytest.mark.asyncio
async def test_compacted_turns_are_still_readable(monkeypatch):
    owner = f"user:history-{uuid4().hex[:8]}"
    conv_id, run_ids = _seed(owner)
    monkeypatch.setattr(settings, "history_raw_runs", 1)
    monkeypatch.setattr(settings, "model_context_window", 1000)
    monkeypatch.setattr(settings, "history_compact_ratio", 0.65)
    with SessionLocal() as db:
        db.add(
            ContextSnapshot(
                id=str(uuid4()),
                run_id=run_ids[-1],
                conversation_id=conv_id,
                owner_key=owner,
                turn_no=3,
                step_no=1,
                model=settings.model,
                tokens_in=900,
                payload_version=1,
                payload_json={"version": 1, "step": 1, "categories": []},
                size_bytes=100,
            )
        )
        db.commit()

    async def fake_summary(_source: str) -> str:
        return "前两轮摘要"

    try:
        assert await maybe_compact_history(conv_id, owner, summarizer=fake_summary)
        with SessionLocal() as db:
            summary = db.scalar(
                select(ConversationSummary).where(
                    ConversationSummary.conversation_id == conv_id
                )
            )
            assert summary is not None
            assert (summary.from_turn_no, summary.to_turn_no) == (1, 2)

        turns, _note = read_history(owner, conv_id, from_turn=1, to_turn=1)
        assert turns[0]["user"] == "第1轮问题"
        assert turns[0]["assistant"] == "第1轮回答"

        scope = SimpleNamespace(owner_key=owner, conversation_id=conv_id)
        text, _summary, ok, error, _ = await run_read_history({"from_turn": 1}, scope)
        assert ok is True and error is None
        assert "第1轮问题" in text
    finally:
        _cleanup(conv_id, run_ids)


def test_history_keyword_search_and_owner_scope():
    owner = f"user:history-{uuid4().hex[:8]}"
    other = f"user:history-{uuid4().hex[:8]}"
    conv_id, run_ids = _seed(owner)
    try:
        turns, _note = read_history(owner, conv_id, query="第2轮")
        assert [turn["turn_no"] for turn in turns] == [2]

        denied, note = read_history(other, conv_id, from_turn=1)
        assert denied == [] and "无权" in note
    finally:
        _cleanup(conv_id, run_ids)


def test_missing_messages_fall_back_to_summary():
    owner = f"user:history-{uuid4().hex[:8]}"
    conv_id, run_ids = _seed(owner, turns=1)
    try:
        with SessionLocal() as db:
            db.add(
                ConversationSummary(
                    id=str(uuid4()),
                    conversation_id=conv_id,
                    owner_key=owner,
                    from_turn_no=1,
                    to_turn_no=1,
                    summary="原始消息已清理，这是摘要",
                    status="active",
                )
            )
            db.execute(delete(Message).where(Message.run_id == run_ids[0]))
            db.commit()
        turns, _note = read_history(owner, conv_id, from_turn=1, to_turn=1)
        assert "摘要" in turns[0]["summary"]
    finally:
        _cleanup(conv_id, run_ids)
