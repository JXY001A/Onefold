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
