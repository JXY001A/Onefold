"""工具管线契约：每个工具都有统一描述符、展示元数据和合法的结构化落库。"""

import json

import pytest

from app.agent.context.snapshot import build_context_snapshot
from app.agent.core.plan import PlanState
from app.agent.policy import build_access_context
from app.agent.tools import registry as tool_registry
from app.agent.tools.registry import TOOL_BY_NAME, ToolContext, ToolScope, execute, specs_for
from app.config import settings
from app.services.infra import tool_audit


def test_every_registered_tool_has_descriptor_and_display_metadata(monkeypatch):
    monkeypatch.setattr(settings, "search_enabled", True)
    args = ("web_search", "fetch_url")
    flags = {"history": True, "memory": True, "knowledge": True, "files": True}
    user_names = {
        spec["function"]["name"]
        for spec in specs_for(args, guest=False, **flags)
    }
    guest_names = {
        spec["function"]["name"]
        for spec in specs_for(args, guest=True, **flags)
    }
    admin_names = {
        spec["function"]["name"]
        for spec in specs_for(
            args,
            guest=False,
            access=build_access_context("user:a1", "admin"),
            **flags,
        )
    }
    names = user_names | guest_names | admin_names
    assert names == set(TOOL_BY_NAME)
    assert "run_code" in user_names and "run_skill_script" not in user_names
    assert "run_skill_script" in guest_names and "run_code" not in guest_names
    assert "list_public_knowledge_pages" in admin_names
    assert "list_public_knowledge_pages" not in user_names
    for name in names:
        descriptor = TOOL_BY_NAME[name]
        assert descriptor.label
        assert descriptor.kind
        assert callable(descriptor.runner)
        assert set(descriptor.display({}, {})) == {"label", "kind", "target"}


def test_descriptor_targets_cover_file_code_and_install():
    assert TOOL_BY_NAME["write_file"].display(
        {"path": "/workspace/a.html"}, {"path": "/workspace/a.html"}
    )["target"] == "/workspace/a.html"
    assert TOOL_BY_NAME["run_code"].display(
        {"language": "python", "code": "print(1)"}, {}
    )["target"] == "python 代码"
    assert TOOL_BY_NAME["install_github_skill"].display(
        {"url": "https://github.com/a/b"}, {"name": "demo"}
    )["target"] == "demo"
    assert TOOL_BY_NAME["search_knowledge"].display(
        {"query": "召回率"}, {}
    )["kind"] == "knowledge_search"


@pytest.mark.asyncio
async def test_execute_attaches_unified_display(monkeypatch):
    monkeypatch.setattr(tool_registry, "save_tool_call", lambda **_kwargs: None)
    plan = PlanState()
    result = await execute(
        "todo_write",
        '{"goal":"研究","items":[{"title":"检索","status":"in_progress"}]}',
        ToolContext(run_id="r1", query="q", step=1, plan=plan),
        "call-display",
    )
    assert result.data["display"] == {
        "label": "更新计划",
        "kind": "plan",
        "target": "研究",
    }


def test_snapshot_captures_every_tool_result_generically():
    messages = [
        {"role": "system", "content": "系统"},
        {"role": "user", "content": "当前问题"},
    ]
    for index, name in enumerate(TOOL_BY_NAME):
        call_id = f"call-{index}"
        messages.append({
            "role": "assistant",
            "content": "",
            "tool_calls": [{
                "id": call_id,
                "type": "function",
                "function": {"name": name, "arguments": "{}"},
            }],
        })
        messages.append({
            "role": "tool",
            "tool_call_id": call_id,
            "name": name,
            "content": f"{name} ok",
        })
    payload = build_context_snapshot(
        step=1,
        messages=messages,
        status_bar={},
        tools=[],
        chunks=[],
        usage={"prompt_tokens": 1000, "completion_tokens": 10},
    )
    assert payload is not None
    category = next(item for item in payload["categories"] if item["key"] == "tool_results")
    tool_items = [item for item in category["items"] if item["type"] == "tool_result"]
    assert {item["tool_name"] for item in tool_items} == set(TOOL_BY_NAME)


def test_serialize_tool_data_is_always_valid_json(monkeypatch):
    monkeypatch.setattr(tool_audit, "DATA_MAX", 200)
    raw = tool_audit.serialize_tool_data({
        "display": {"label": "执行代码", "kind": "code", "target": "python 代码"},
        "stdout": "x" * 5000,
        "items": [{"title": str(index)} for index in range(100)],
    })
    parsed = json.loads(raw)
    assert parsed["display"]["kind"] == "code"
    assert parsed.get("truncated") or len(parsed["items"]) <= 50


@pytest.mark.asyncio
async def test_every_descriptor_dispatches_through_execute(monkeypatch):
    monkeypatch.setattr(tool_registry, "save_tool_call", lambda **_kwargs: None)

    async def fake_scope_tool(_args, _scope):
        return "ok", "ok", True, None, {"echo": True}

    async def fake_web(*_args, **_kwargs):
        return "ok", 1, {"kind": "search", "items": []}

    for name in (
        "run_search_knowledge",
        "run_read_history",
        "run_search_memory",
        "run_read_file",
        "run_list_files",
        "run_write_file",
        "run_code",
        "run_skill_script",
        "run_install_github_skill",
        "run_read_attachment",
        "run_analyze_image",
        "run_list_knowledge_pages",
        "run_read_knowledge_page",
        "run_save_knowledge_page_draft",
        "run_update_knowledge_page_meta",
        "run_manage_knowledge_taxonomy",
        "run_list_public_knowledge_pages",
        "run_read_public_knowledge_page",
        "run_publish_public_knowledge_page",
        "run_unpublish_public_knowledge_page",
        "run_update_public_knowledge_page_meta",
        "run_manage_public_knowledge_taxonomy",
    ):
        monkeypatch.setattr(tool_registry, name, fake_scope_tool)
    monkeypatch.setattr(tool_registry.web, "search", fake_web)
    monkeypatch.setattr(tool_registry.web, "fetch", fake_web)

    for descriptor in tool_registry.TOOL_DESCRIPTORS:
        plan = PlanState()
        ctx = ToolContext(
            run_id="run-contract",
            query="q",
            step=1,
            plan=plan,
            scope=ToolScope(
                "user:u1",
                "conv-1",
                role="admin",
                access=build_access_context("user:u1", "admin", conversation_id="conv-1"),
            ),
        )
        if descriptor.name == "todo_write":
            args = '{"goal":"目标","items":[{"title":"步骤","status":"in_progress"}]}'
        elif descriptor.name == "render_chart":
            args = '{"type":"line","title":"趋势","x":["a","b"],"series":[{"name":"s","data":[1,2]}]}'
        else:
            args = "{}"
        result = await execute(descriptor.name, args, ctx, f"call-{descriptor.name}")
        assert result.ok is True, descriptor.name
        assert result.data["display"]["label"] == descriptor.label
        assert result.data["display"]["kind"] == descriptor.kind
