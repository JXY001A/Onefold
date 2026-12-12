"""历史/记忆工具：注册开关、参数校验与输出格式。"""

from types import SimpleNamespace

import pytest

from app.agent.tools import history_tool, memory_tool
from app.agent.tools import registry as tool_mod
from app.agent.tools.registry import ToolContext, ToolScope, execute, specs_for


def _history_scope():
    return SimpleNamespace(owner_key="user:u1", conversation_id="conv-1")


def _memory_scope():
    return SimpleNamespace(owner_key="user:u1")


def test_specs_follow_history_and_memory_flags():
    history_specs = [s["function"]["name"] for s in specs_for((), True, False)]
    memory_specs = [s["function"]["name"] for s in specs_for((), False, True)]
    assert history_tool.HISTORY_TOOL in history_specs
    assert memory_tool.MEMORY_TOOL not in history_specs
    assert memory_tool.MEMORY_TOOL in memory_specs
    assert history_tool.HISTORY_TOOL not in memory_specs


@pytest.mark.asyncio
async def test_history_tool_renders_turns(monkeypatch):
    def fake_read(*_args, **_kwargs):
        return [{
            "turn_no": 2,
            "started_at": "2026-12-01T10:00:00",
            "user": "之前的问题",
            "assistant": "之前的回答",
            "tools": ["- web_search(...) → 正文已省略"],
            "summary": "",
        }], "读取第 2 轮"

    monkeypatch.setattr(history_tool, "read_history", fake_read)
    text, summary, ok, error, _ = await history_tool.run_read_history(
        {"from_turn": 2}, _history_scope()
    )
    assert ok is True and error is None
    assert "第 2 轮" in text and "之前的问题" in text
    assert "工具调用" in text
    assert "读取第 2 轮" in summary


@pytest.mark.asyncio
async def test_history_tool_requires_query_or_turn():
    _text, _summary, ok, error, _ = await history_tool.run_read_history({}, _history_scope())
    assert ok is False
    assert error == "history_args_empty"


@pytest.mark.asyncio
async def test_memory_tool_renders_and_handles_disabled(monkeypatch):
    monkeypatch.setattr(memory_tool, "memory_enabled_for", lambda _owner: True)
    monkeypatch.setattr(
        memory_tool,
        "search_memory",
        lambda *_a, **_k: [{
            "id": "m1",
            "kind": "card",
            "category": "偏好",
            "text": "用户偏好 Python",
            "confidence": 0.9,
            "pinned": False,
            "mention_count": 2,
            "source_run_id": None,
            "updated_at": "2026-12-01T00:00:00",
        }],
    )
    text, summary, ok, error, _ = await memory_tool.run_search_memory(
        {"query": "Python"}, _memory_scope()
    )
    assert ok is True and error is None
    assert "偏好" in text and "Python" in text
    assert "找到 1 条" in summary

    monkeypatch.setattr(memory_tool, "memory_enabled_for", lambda _owner: False)
    text, _summary, ok, _error, _ = await memory_tool.run_search_memory({}, _memory_scope())
    assert ok is True and "已关闭" in text


@pytest.mark.asyncio
async def test_execute_routes_history_and_memory(monkeypatch):
    async def fake_history(_args, _scope):
        return "历史正文", "读取 1 轮", True, None, None

    async def fake_memory(_args, _scope):
        return "记忆正文", "找到 1 条", True, None, None

    monkeypatch.setattr(tool_mod, "run_read_history", fake_history)
    monkeypatch.setattr(tool_mod, "run_search_memory", fake_memory)
    monkeypatch.setattr(tool_mod, "save_tool_call", lambda **_kwargs: None)
    ctx = ToolContext(
        run_id="run-1",
        query="问题",
        step=1,
        scope=ToolScope("user:u1", "conv-1"),
    )
    history = await execute(history_tool.HISTORY_TOOL, '{"from_turn":1}', ctx, "c1")
    memory = await execute(memory_tool.MEMORY_TOOL, '{"query":"偏好"}', ctx, "c2")
    assert history.ok is True and history.text == "历史正文"
    assert memory.ok is True and memory.text == "记忆正文"
