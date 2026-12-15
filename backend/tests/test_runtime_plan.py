"""Runtime + todo_write：计划事件、状态栏与最后一轮收尾提示。"""

import json
from dataclasses import replace

import pytest

from app.agent.core import runtime as runtime_module
from app.agent.core.runtime import AgentRuntime
from app.agent.core.spec import resolve_run_spec


@pytest.mark.asyncio
async def test_runtime_creates_plan_and_hints_final_step(monkeypatch):
    calls: list[dict] = []

    async def fake_stream(messages, tools=None, **kwargs):
        calls.append({"tools": tools, "messages": messages})
        if len(calls) == 1:
            yield {
                "type": "tool_calls",
                "calls": [{
                    "id": "call-plan",
                    "name": "todo_write",
                    "arguments": json.dumps({
                        "goal": "测试计划",
                        "items": [{"title": "检索资料", "status": "in_progress"}],
                    }, ensure_ascii=False),
                }],
            }
        else:
            yield {"type": "delta", "content": "完成"}
            yield {"type": "usage", "usage": {"prompt_tokens": 5, "completion_tokens": 1}}

    monkeypatch.setattr(runtime_module, "stream_with_tools", fake_stream)
    monkeypatch.setattr(runtime_module, "collect_rag_chunks", lambda *a, **k: [])
    spec = replace(resolve_run_spec("member"), max_steps=2)
    agent = AgentRuntime()
    events = [
        event
        async for event in agent.run("问题", spec=spec, run_id="run-plan", memory_text="")
    ]

    assert agent.plan.items[0]["status"] == "in_progress"
    assert any(event["type"] == "tool_result" and event["data"]["detail"]["kind"] == "plan" for event in events)
    activity_states = {
        event["data"]["state"] for event in events if event["type"] == "activity"
    }
    assert {"thinking", "tool_running", "generating", "finalizing"} <= activity_states
    # 工具在所有轮次保持不变；收尾只靠状态栏提示
    assert calls[0]["tools"] == calls[1]["tools"]
    assert "这是最后一步" not in calls[0]["messages"][-1]["content"]
    assert "这是最后一步" in calls[1]["messages"][-1]["content"]
    assert any(step.name == "status_bar" for step in agent.trace.steps)


@pytest.mark.asyncio
async def test_runtime_accepts_parallel_in_progress(monkeypatch):
    calls: list[dict] = []

    async def fake_stream(messages, tools=None, **kwargs):
        calls.append({"messages": messages})
        if len(calls) == 1:
            yield {
                "type": "tool_calls",
                "calls": [{
                    "id": "call-plan",
                    "name": "todo_write",
                    "arguments": json.dumps({
                        "items": [
                            {"id": "t1", "title": "检索 A", "status": "in_progress"},
                            {"id": "t2", "title": "检索 B", "status": "pending"},
                        ],
                    }, ensure_ascii=False),
                }],
            }
        elif len(calls) == 2:
            yield {
                "type": "tool_calls",
                "calls": [{
                    "id": "call-update",
                    "name": "todo_write",
                    "arguments": json.dumps({
                        "items": [
                            {"id": "t1", "title": "检索 A", "status": "done"},
                            {"id": "t2", "title": "检索 B", "status": "in_progress"},
                            {"id": "t3", "title": "汇总", "status": "in_progress"},
                        ],
                    }, ensure_ascii=False),
                }],
            }
        else:
            yield {"type": "delta", "content": "完成"}

    monkeypatch.setattr(runtime_module, "stream_with_tools", fake_stream)
    monkeypatch.setattr(runtime_module, "collect_rag_chunks", lambda *a, **k: [])
    spec = replace(resolve_run_spec("member"), max_steps=3)
    agent = AgentRuntime()
    events = [
        event
        async for event in agent.run("问题", spec=spec, run_id="run-parallel", memory_text="")
    ]

    plans = [
        event["data"]["detail"]["plan"]
        for event in events
        if event["type"] == "tool_result"
        and event["data"]["detail"]
        and event["data"]["detail"].get("kind") == "plan"
    ]
    assert len(plans) == 2
    assert plans[-1]["version"] == 2
    assert plans[-1]["current_item_id"] == "t2"
    assert plans[-1]["counts"]["in_progress"] == 2
    assert "下一步是最后一步" in calls[1]["messages"][-1]["content"]
