"""新会话推荐问题：无个人数据时回退能力，有个人数据时基于近期活动/记忆生成。"""

from __future__ import annotations

from uuid import uuid4

from sqlalchemy import delete

from app.db import SessionLocal
from app.models import Conversation, KnowledgePage, MemoryItem, MemorySetting
from app.services.chat_suggestions import CAPABILITY_SUGGESTIONS, build_suggestions


def _cleanup(owner: str) -> None:
    with SessionLocal() as db:
        db.execute(delete(Conversation).where(Conversation.owner_key == owner))
        db.execute(delete(KnowledgePage).where(KnowledgePage.owner_key == owner))
        db.execute(delete(MemoryItem).where(MemoryItem.owner_key == owner))
        db.execute(delete(MemorySetting).where(MemorySetting.owner_key == owner))
        db.commit()


def test_suggestions_fallback_and_personalized():
    owner = f"user:suggest-{uuid4().hex[:8]}"
    try:
        fallback = build_suggestions(owner)
        assert fallback["source"] == "default"
        assert fallback["suggestions"] == CAPABILITY_SUGGESTIONS[:3]

        with SessionLocal() as db:
            db.add(Conversation(id=str(uuid4()), owner_key=owner, title="Agent 平台架构评审"))
            db.add(KnowledgePage(id=str(uuid4()), owner_key=owner, title="概率与统计基础"))
            db.add(
                MemoryItem(
                    id=str(uuid4()),
                    owner_key=owner,
                    owner_kind="user",
                    kind="card",
                    category="项目",
                    key="main-project",
                    value={"text": "Onefold"},
                    text="主要项目：Onefold，个人 Agent 平台",
                )
            )
            db.commit()

        result = build_suggestions(owner)
        assert result["source"] == "personal"
        joined = "\n".join(result["suggestions"])
        assert "Agent 平台架构评审" in joined
        assert "概率与统计基础" in joined
        assert "Onefold，个人 Agent 平台" in joined

        # 关闭记忆后不再从记忆生成推荐
        with SessionLocal() as db:
            db.add(MemorySetting(owner_key=owner, enabled=False))
            db.commit()
        disabled = build_suggestions(owner)
        assert all("Onefold，个人 Agent 平台" not in item for item in disabled["suggestions"])
    finally:
        _cleanup(owner)
