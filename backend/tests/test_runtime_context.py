"""Runtime 每步生成上下文快照，并保留真实 usage/cache。"""

from dataclasses import replace

import pytest

from app.agent.core import runtime as runtime_module
from app.agent.core.runtime import AgentRuntime
from app.agent.core.spec import resolve_run_spec


@pytest.mark.asyncio
async def test_runtime_collects_snapshot_per_step(monkeypatch):
    async def fake_stream(*_args, **_kwargs):
        yield {"type": "delta", "content": "回答"}
        yield {
            "type": "usage",
            "usage": {
                "prompt_tokens": 120,
                "completion_tokens": 6,
                "prompt_cache_hit_tokens": 80,
                "prompt_cache_miss_tokens": 40,
            },
        }

    monkeypatch.setattr(runtime_module, "stream_with_tools", fake_stream)
    monkeypatch.setattr(runtime_module, "collect_rag_chunks", lambda *a, **k: [])
    spec = replace(resolve_run_spec("member"), max_steps=1)
    agent = AgentRuntime()
    _ = [
        event
        async for event in agent.run(
            "上下文测试", spec=spec, run_id="run-ctx", owner_key="user:u1"
        )
    ]

    assert len(agent.trace.context_snapshots) == 1
    snapshot = agent.trace.context_snapshots[0]
    assert snapshot["step"] == 1
    assert snapshot["usage"]["prompt_tokens"] == 120
    assert snapshot["usage"]["cache_hit_tokens"] == 80
    keys = [category["key"] for category in snapshot["categories"]]
    assert "system" in keys and "current_query" in keys


@pytest.mark.asyncio
async def test_tool_results_are_in_final_step_snapshot(monkeypatch):
    async def fake_stream(*_args, **_kwargs):
        yield {
            "type": "tool_calls",
            "calls": [{
                "id": "call_1",
                "name": "web_search",
                "arguments": '{"query":"测试"}',
            }],
        }
        yield {"type": "usage", "usage": {"prompt_tokens": 100, "completion_tokens": 2}}

    async def fake_execute(name, raw_args, ctx, call_id):
        from app.agent.tools.tool_context import ToolResult

        return ToolResult("工具结果正文", "找到 1 条", True, 1, None, {"items": []})

    monkeypatch.setattr(runtime_module, "stream_with_tools", fake_stream)
    monkeypatch.setattr(runtime_module, "collect_rag_chunks", lambda *a, **k: [])
    monkeypatch.setattr(runtime_module.tool_registry, "execute", fake_execute)
    spec = replace(resolve_run_spec("member"), max_steps=1, tools=("web_search",))
    agent = AgentRuntime()
    _ = [
        event
        async for event in agent.run(
            "测试工具快照", spec=spec, run_id="run-tool-ctx", owner_key="user:u1"
        )
    ]
    snapshot = agent.trace.context_snapshots[-1]
    category = next(item for item in snapshot["categories"] if item["key"] == "tool_results")
    entry = next(item for item in category["items"] if item["type"] == "tool_result")
    assert entry["tool_name"] == "web_search"
    assert "工具结果正文" in entry["content"]
