"""会话面板上下文 API：归属、步骤摘要与条目回源。"""

from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import delete

from app.api.chat.context import context_item, latest_context, run_context
from app.api.core.deps import Principal
from app.db import SessionLocal
from app.models import ContextSnapshot, Conversation, Message, Run, ToolCall
from app.roles import OwnerKind
from app.services.runs.context_view import repair_tool_results, tool_timing
from app.services.runs.context_store import _delta_categories, save_context_snapshots


def _principal(user_id: str = "u1") -> Principal:
    return Principal(OwnerKind.USER, user_id, "member")


def _seed(owner: str = "user:u1"):
    conv_id, run_id, message_id = str(uuid4()), str(uuid4()), str(uuid4())
    payload = {
        "version": 1,
        "step": 1,
        "usage": {"prompt_tokens": 100, "completion_tokens": 5, "estimated": False},
        "categories": [
            {
                "key": "history",
                "label": "历史消息",
                "tokens": 60,
                "pct": 60.0,
                "items": [{
                    "id": "history:1", "type": "user", "title": "用户消息",
                    "tokens": 60, "preview": "预览", "precision": "ref",
                    "source": {"type": "message", "message_id": message_id},
                }, {
                    "id": "history:2", "type": "tool_notes", "title": "历史工具调用摘要",
                    "tokens": 10, "preview": "[历史工具调用摘要] memory_search(...)",
                    "precision": "preview", "source": {},
                }],
            },
            {
                "key": "rag",
                "label": "RAG 片段",
                "tokens": 40,
                "pct": 40.0,
                "items": [{
                    "id": "rag:c1", "type": "chunk", "title": "c1 · a.md",
                    "tokens": 40, "preview": "RAG 预览", "precision": "ref",
                    "source": {"type": "chunk", "chunk_id": "missing-chunk"},
                }],
            },
            {
                "key": "tool_results",
                "label": "工具结果",
                "tokens": 5,
                "pct": 5.0,
                "items": [{
                    "id": "tool_results:3", "type": "tool_result", "title": "web_search",
                    "tokens": 5, "preview": "结果预览", "precision": "preview",
                    "source": {}, "tool_name": "web_search", "tool_call_id": "call_1",
                }],
            },
        ],
    }
    with SessionLocal() as db:
        db.add(Conversation(id=conv_id, owner_key=owner, title="上下文测试"))
        db.add(Run(
            id=run_id, owner_key=owner, conversation_id=conv_id, turn_no=1,
            spec_json='{"model":"deepseek-flash"}',
        ))
        db.add(Message(
            id=message_id, run_id=run_id, role="user", content="原始历史正文", seq=1
        ))
        db.add(ToolCall(
            id=str(uuid4()), run_id=run_id, tool_name="web_search",
            llm_call_id="call_1", status="ok", elapsed_ms=1234, step=1,
        ))
        db.add(ContextSnapshot(
            id=str(uuid4()), run_id=run_id, conversation_id=conv_id,
            owner_key=owner, turn_no=1, step_no=1, model="deepseek-flash",
            tokens_in=100, tokens_out=5, estimated=False,
            payload_version=1, payload_json=payload, size_bytes=100,
        ))
        db.commit()
    return conv_id, run_id


def _cleanup(conv_id: str, run_id: str) -> None:
    with SessionLocal() as db:
        db.execute(delete(ContextSnapshot).where(ContextSnapshot.run_id == run_id))
        db.execute(delete(ToolCall).where(ToolCall.run_id == run_id))
        db.execute(delete(Message).where(Message.run_id == run_id))
        db.execute(delete(Run).where(Run.id == run_id))
        db.execute(delete(Conversation).where(Conversation.id == conv_id))
        db.commit()


def test_context_endpoints_scope_and_resolve_items():
    conv_id, run_id = _seed()
    try:
        with SessionLocal() as db:
            latest = latest_context(conv_id, _principal(), db)
            assert latest["latest_run_id"] == run_id
            assert latest["runs"][0]["steps"] == 1

            detail = run_context(run_id, None, _principal(), db)
            assert detail["step"]["step"] == 1
            counts = {
                category["key"]: category["item_count"]
                for category in detail["steps"][0]["categories"]
            }
            assert counts["user_messages"] == 1 and counts["history"] == 1
            assert "conversation_summary" not in counts

            message = context_item(run_id, 1, "history:1", _principal(), db)
            assert message["content"] == "原始历史正文" and message["source_alive"] is True

            note = context_item(run_id, 1, "history:2", _principal(), db)
            assert note["source_alive"] is True
            assert note["content"].startswith("[历史工具调用摘要]")

            tool = context_item(run_id, 1, "tool_results:3", _principal(), db)
            assert tool["elapsed_ms"] == 1234
            listed = next(
                item
                for category in detail["step"]["payload"]["categories"]
                if category["key"] == "tool_results"
                for item in category["items"]
                if item["id"] == "tool_results:3"
            )
            assert listed["elapsed_ms"] == 1234

            missing = context_item(run_id, 1, "rag:c1", _principal(), db)
            assert missing["source_alive"] is False
            assert missing["content"] == "RAG 预览"

            with pytest.raises(HTTPException) as other:
                run_context(run_id, None, _principal("u2"), db)
            assert other.value.status_code == 404

            with pytest.raises(HTTPException) as guest:
                latest_context(conv_id, Principal(OwnerKind.GUEST, "g1"), db)
            assert guest.value.status_code == 404
    finally:
        _cleanup(conv_id, run_id)


def test_guest_can_read_own_context():
    conv_id, run_id = _seed("guest:g1")
    try:
        with SessionLocal() as db:
            latest = latest_context(conv_id, Principal(OwnerKind.GUEST, "g1"), db)
            assert latest["latest_run_id"] == run_id
            detail = run_context(
                run_id, None, Principal(OwnerKind.GUEST, "g1"), db
            )
            assert detail["step"]["step"] == 1
    finally:
        _cleanup(conv_id, run_id)


def test_save_context_snapshots_is_bounded_and_silent_for_missing_run():
    save_context_snapshots("missing-run", [{"step": 1}])
    conv_id, run_id = _seed()
    try:
        save_context_snapshots(
            run_id,
            [{"step": 2, "version": 1, "usage": {"prompt_tokens": 7}, "categories": []}],
        )
        with SessionLocal() as db:
            rows = db.query(ContextSnapshot).filter(ContextSnapshot.run_id == run_id).all()
            assert any(row.step_no == 2 and row.tokens_in == 7 for row in rows)
    finally:
        _cleanup(conv_id, run_id)


def test_delta_categories_only_include_current_round_content():
    payload = {
        "categories": [
            {"key": "system", "label": "系统提示词", "tokens": 1000, "items": [
                {"id": "system:0", "tokens": 1000},
            ]},
            {"key": "user_messages", "label": "用户消息", "tokens": 110, "items": [
                {"id": "current_query:9", "tokens": 10},
                {"id": "history:1", "tokens": 100},
            ]},
            {"key": "assistant_messages", "label": "助手消息", "tokens": 220, "items": [
                {"id": "assistant:9", "tokens": 20},
                {"id": "history:2", "tokens": 200},
            ]},
            {"key": "tool_results", "label": "工具结果", "tokens": 55, "items": [
                {"id": "tool_results:3", "tokens": 5},
                {"id": "tool_results:4", "tokens": 50, "source": {"type": "message", "run_id": "other-run"}},
            ]},
        ],
    }
    full = _delta_categories(payload, "current-run", True)
    assert sum(item["tokens"] for item in full) == 1385
    delta = _delta_categories(payload, "current-run", False)
    assert {item["key"]: item["tokens"] for item in delta} == {
        "user_messages": 10,
        "assistant_messages": 20,
        "tool_results": 5,
    }


def test_tool_timing_uses_history_source_run():
    prior_run_id = str(uuid4())
    message_id = str(uuid4())
    call_id = "call_history"
    with SessionLocal() as db:
        db.add(Run(
            id=prior_run_id, conversation_id=str(uuid4()), turn_no=1,
            owner_key="user:u1", status="done",
        ))
        db.add(Message(
            id=message_id, run_id=prior_run_id, role="tool",
            content="结果", tool_call_id=call_id, tool_name="web_search", seq=1,
        ))
        db.add(ToolCall(
            id=str(uuid4()), run_id=prior_run_id, tool_name="web_search",
            llm_call_id=call_id, status="ok", elapsed_ms=321, step=1,
        ))
        db.commit()
        current = type("RunRef", (), {"id": "current-run"})()
        item = {
            "tool_call_id": call_id,
            "source": {"type": "message", "message_id": message_id},
        }
        assert tool_timing(db, current, item) == {"elapsed_ms": 321}
        db.query(ToolCall).filter(ToolCall.run_id == prior_run_id).delete()
        db.query(Message).filter(Message.run_id == prior_run_id).delete()
        db.query(Run).filter(Run.id == prior_run_id).delete()
        db.commit()



def test_repair_tool_results_recovers_truncated_old_snapshot():
    run_id = str(uuid4())
    conv_id = str(uuid4())
    with SessionLocal() as db:
        db.add(Run(
            id=run_id, conversation_id=conv_id, turn_no=1,
            owner_key="user:u1", status="done",
        ))
        db.add(Message(
            id=str(uuid4()), run_id=run_id, role="assistant", content="", seq=1,
            tool_calls_json='[{"id":"call_old","type":"function","function":{"name":"write_file","arguments":"{\"path\":\"a\"}"}}]',
        ))
        db.add(Message(
            id=str(uuid4()), run_id=run_id, role="tool", content="写入成功",
            tool_call_id="call_old", tool_name="write_file", seq=2,
        ))
        db.commit()
        run = db.get(Run, run_id)
        payload = {"categories": [{
            "key": "tool_results", "label": "工具结果", "tokens": 99, "items": [],
        }]}
        repair_tool_results(db, run, payload, 1)
        category = payload["categories"][0]
        assert len(category["items"]) == 1
        assert category["items"][0]["tool_name"] == "write_file"
        assert category["items"][0]["tool_call_id"] == "call_old"
        assert category["items"][0]["content"] == "写入成功"
        db.query(Message).filter(Message.run_id == run_id).delete()
        db.query(Run).filter(Run.id == run_id).delete()
        db.commit()


def test_context_item_finds_repaired_tool_result():
    conv_id, run_id = str(uuid4()), str(uuid4())
    with SessionLocal() as db:
        db.add(Conversation(id=conv_id, owner_key="user:u1", title="回源测试"))
        db.add(Run(id=run_id, owner_key="user:u1", conversation_id=conv_id, turn_no=1))
        db.add(Message(
            id=str(uuid4()), run_id=run_id, role="assistant", content="", seq=1,
            tool_calls_json='[{"id":"call_repair","type":"function","function":{"name":"write_file","arguments":"{\\"path\\":\\"/workspace/a\\"}"}}]',
        ))
        db.add(Message(
            id=str(uuid4()), run_id=run_id, role="tool", content="写入成功",
            tool_call_id="call_repair", tool_name="write_file", seq=2,
        ))
        db.add(ContextSnapshot(
            id=str(uuid4()), run_id=run_id, conversation_id=conv_id,
            owner_key="user:u1", turn_no=1, step_no=1, model="m",
            tokens_in=10, tokens_out=2, estimated=False, payload_version=2,
            payload_json={"version": 2, "step": 1, "categories": [{
                "key": "tool_results", "label": "工具结果", "tokens": 0, "items": [],
            }]},
            size_bytes=100,
        ))
        db.commit()
    try:
        with SessionLocal() as db:
            result = context_item(
                run_id, 1, "tool_results:recovered:call_repair", _principal(), db
            )
            assert result["content"] == "写入成功"
            assert result["item"]["tool_name"] == "write_file"
            assert result["source_alive"] is True
    finally:
        with SessionLocal() as db:
            db.execute(delete(ContextSnapshot).where(ContextSnapshot.run_id == run_id))
            db.execute(delete(Message).where(Message.run_id == run_id))
            db.execute(delete(Run).where(Run.id == run_id))
            db.execute(delete(Conversation).where(Conversation.id == conv_id))
            db.commit()
