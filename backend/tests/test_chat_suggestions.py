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
        assert len(fallback["suggestions"]) == 3
        assert len(set(fallback["suggestions"])) == 3
        assert all(item in CAPABILITY_SUGGESTIONS for item in fallback["suggestions"])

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


def test_parse_model_suggestions_validation():
    from app.services.chat_suggestions import _parse_model_suggestions

    assert _parse_model_suggestions(
        '```json\n{"suggestions":["第一条问题内容","第二条问题内容","第三条问题内容"]}\n```'
    ) == ["第一条问题内容", "第二条问题内容", "第三条问题内容"]
    assert _parse_model_suggestions("not json") is None
    assert _parse_model_suggestions('{"suggestions": "bad"}') is None


import pytest


@pytest.mark.asyncio
async def test_generate_suggestions_uses_model_and_cache(monkeypatch):
    from app.services import chat_suggestions as svc

    owner = f"user:suggest-model-{uuid4().hex[:8]}"
    try:
        with SessionLocal() as db:
            db.add(Conversation(id=str(uuid4()), owner_key=owner, title="向量检索性能优化"))
            db.commit()

        calls: list[dict] = []

        async def fake_model(context, *, limit=3):
            calls.append(context)
            return ["对比 HNSW 与 IVF 索引的召回差异", "为向量检索设计一套压测方案", "整理知识库《概率与统计基础》的重点速查"]

        monkeypatch.setattr(svc.settings, "openrouter_api_key", "test-key")
        monkeypatch.setattr(svc, "_model_suggestions", fake_model)
        svc._CACHE.clear()

        first = await svc.generate_suggestions(owner)
        assert first["source"] == "model"
        assert first["suggestions"][0] == "对比 HNSW 与 IVF 索引的召回差异"
        assert len(first["suggestions"]) == 3
        assert len(calls) == 1

        # 相同上下文命中缓存，不重复调用模型
        second = await svc.generate_suggestions(owner)
        assert second == first
        assert len(calls) == 1

        # 模型失败时回退规则结果（个人上下文仍在）
        svc._CACHE.clear()

        async def failing_model(context, *, limit=3):
            return None

        monkeypatch.setattr(svc, "_model_suggestions", failing_model)
        fallback = await svc.generate_suggestions(owner)
        assert fallback["source"] == "personal"
        assert "向量检索性能优化" in "\n".join(fallback["suggestions"])
    finally:
        svc._CACHE.pop(owner, None)
        _cleanup(owner)
