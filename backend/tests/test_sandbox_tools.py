"""沙箱/文件工具：角色可见工具、代码执行转交与 Skill 脚本校验。"""

from __future__ import annotations

from uuid import uuid4

import pytest

from app.agent.tools import sandbox_tool
from app.agent.tools.registry import specs_for
from app.agent.tools.sandbox_tool import run_code, run_skill_script
from app.db import SessionLocal
from app.models import Skill
from tests.conftest import cleanup_owner


class Scope:
    def __init__(self, owner_key: str, conversation_id: str, skill_ids=(), run_id=None):
        self.owner_key = owner_key
        self.conversation_id = conversation_id
        self.skill_ids = frozenset(skill_ids)
        self.run_id = run_id


def _names(**kwargs):
    return {spec["function"]["name"] for spec in specs_for((), **kwargs)}


def test_sandbox_image_default_and_capability_hints():
    from types import SimpleNamespace

    from app.agent.tools.sandbox_tool import RUN_CODE_SPEC, RUN_SKILL_SPEC
    from app.config import settings
    from app.services.skills.skill_store import render_header_items

    assert settings.sandbox_python_image == "onefold-sandbox:py312"
    assert not hasattr(settings, "sandbox_node_image")
    assert "Node.js 20" in RUN_CODE_SPEC["function"]["description"]
    assert "Node.js 20" in RUN_SKILL_SPEC["function"]["description"]
    assert "Pillow" in RUN_CODE_SPEC["function"]["description"]
    assert "numpy" in RUN_CODE_SPEC["function"]["description"]
    assert "pandas" in RUN_CODE_SPEC["function"]["description"]
    assert "预装" in RUN_SKILL_SPEC["function"]["description"]
    header = render_header_items([
        {
            "id": "s1", "name": "demo", "visibility": "personal", "version": "v1.0.0",
            "description": "demo", "path": "/skills/s1/SKILL.md",
            "has_script": True, "script_runtimes": ["python"],
            "summary": "",
        },
        {"__skill_forced__": [{"id": "s1", "name": "demo"}]},
    ])
    assert "沙箱预装" in header and "Pillow" in header and "Node.js 20" in header
    assert "numpy" in header and "pandas" in header


def test_guest_tool_schema_is_read_and_public_script_only():
    guest = _names(files=True, guest=True)
    user = _names(files=True, guest=False)
    assert {"read_file", "list_files", "run_skill_script"} <= guest
    assert "write_file" not in guest and "run_code" not in guest
    assert {"write_file", "run_code"} <= user
    assert "run_skill_script" not in user


@pytest.mark.asyncio
async def test_guest_cannot_run_generic_code():
    text, _, ok, code, _ = await run_code(
        {"language": "python", "code": "print(1)"},
        Scope("guest:g1", "c1"),
    )
    assert ok is False
    assert code == "guest_code_denied"
    assert "游客" in text


@pytest.mark.asyncio
async def test_run_code_delegates_to_runner(monkeypatch):
    seen = {}

    async def fake_execute(payload):
        seen.update(payload)
        return {"ok": True, "exit_code": 0, "stdout": "hi", "stderr": "", "duration_ms": 3}

    monkeypatch.setattr(sandbox_tool.client, "execute", fake_execute)
    text, _, ok, _, data = await run_code(
        {"language": "node", "code": "console.log('hi')"},
        Scope("user:u1", "c1", {"s1"}),
    )
    assert ok is True
    assert "hi" in text
    assert seen["language"] == "node"
    assert seen["mode"] == "user"
    assert seen["skill_ids"] == ["s1"]
    assert data["exit_code"] == 0


@pytest.mark.asyncio
async def test_run_code_registers_artifacts(monkeypatch):
    async def fake_execute(payload):
        return {
            "ok": True,
            "exit_code": 0,
            "stdout": "",
            "stderr": "",
            "duration_ms": 2,
            "artifacts": [{"path": "report.pdf", "mime": "application/pdf"}],
        }

    seen = {}

    def fake_register(**kwargs):
        seen.update(kwargs)
        return [
            {
                "id": "a1",
                "name": "report.pdf",
                "mime": "application/pdf",
                "size": 10,
                "preview_url": "/api/artifacts/a1?inline=1",
                "download_url": "/api/artifacts/a1",
            }
        ]

    monkeypatch.setattr(sandbox_tool.client, "execute", fake_execute)
    monkeypatch.setattr(sandbox_tool, "register_artifacts", fake_register)
    _, _, ok, _, data = await run_code(
        {"language": "python", "code": "print(1)"},
        Scope("user:u1", "c1", run_id="run-1"),
    )
    assert ok is True
    assert seen["run_id"] == "run-1"
    assert seen["items"] == [{"path": "report.pdf", "mime": "application/pdf"}]
    assert data["artifacts"][0]["download_url"] == "/api/artifacts/a1"


@pytest.mark.asyncio
async def test_guest_can_run_selected_public_skill_script(monkeypatch):
    owner = f"guest:{uuid4().hex[:8]}"
    skill_id = str(uuid4())
    with SessionLocal() as db:
        db.add(Skill(
            id=skill_id,
            owner_key=None,
            created_by="user:admin",
            name="public-script",
            version="v1.0.0",
            path="/tmp/public-script",
            enabled=True,
            visibility="public",
            description="公共脚本",
            status="active",
            has_script=True,
            script_runtimes=["python"],
            unsupported_scripts=0,
            size=0,
        ))
        db.commit()

    async def fake_execute(payload):
        assert payload["mode"] == "guest"
        assert payload["script"] == "scripts/run.py"
        assert payload["skill_id"] == skill_id
        return {"ok": True, "exit_code": 0, "stdout": "ok", "stderr": "", "duration_ms": 1}

    monkeypatch.setattr(sandbox_tool.client, "execute", fake_execute)
    try:
        text, _, ok, _, _ = await run_skill_script(
            {"skill_id": skill_id, "script": "scripts/run.py", "args": ["a"]},
            Scope(owner, "c1", {skill_id}),
        )
        assert ok is True
        assert "ok" in text
        denied = await run_skill_script(
            {"skill_id": skill_id, "script": "scripts/run.rb"},
            Scope(owner, "c1", {skill_id}),
        )
        assert denied[2] is False
        assert denied[3] == "bad_script"
    finally:
        with SessionLocal() as db:
            db.query(Skill).filter(Skill.id == skill_id).delete()
            db.commit()
        cleanup_owner(owner)

@pytest.mark.asyncio
async def test_run_code_reports_malformed_arguments():
    text, summary, ok, code, _ = await run_code(
        {"language": "ruby", "code": "puts 1"},
        Scope("user:u1", "c1"),
    )
    assert ok is False
    assert code == "bad_language"
    assert "参数错误" in summary
    assert "code 参数" in text

    text, summary, ok, code, _ = await run_code(
        {"language": "python", "code": "   "},
        Scope("user:u1", "c1"),
    )
    assert ok is False
    assert code == "empty_code"
    assert "不能为空" in text


@pytest.mark.asyncio
async def test_run_code_normalizes_common_model_arguments(monkeypatch):
    seen: list[dict] = []

    async def fake_execute(payload):
        seen.append(payload)
        return {"ok": True, "exit_code": 0, "stdout": "ok", "stderr": "", "duration_ms": 2}

    monkeypatch.setattr(sandbox_tool.client, "execute", fake_execute)

    # 省略 language：默认按代码形态推断为 python
    _, _, ok, _, _ = await run_code({"code": "print(1)"}, Scope("user:u1", "c1"))
    assert ok and seen[-1]["language"] == "python" and seen[-1]["code"] == "print(1)"

    # 常见别名归并
    _, _, ok, _, _ = await run_code(
        {"language": "python3", "code": "print(2)"}, Scope("user:u1", "c1")
    )
    assert ok and seen[-1]["language"] == "python"

    # 代码误写进 language 且缺少 code：恢复为 python 执行
    _, _, ok, _, _ = await run_code(
        {"language": "import re\nprint(3)"}, Scope("user:u1", "c1")
    )
    assert ok and seen[-1]["language"] == "python" and "print(3)" in seen[-1]["code"]

    # shell 形态的代码误写进 language：恢复为 bash
    _, _, ok, _, _ = await run_code(
        {"language": "cd /workspace\nls"}, Scope("user:u1", "c1")
    )
    assert ok and seen[-1]["language"] == "bash" and "cd /workspace" in seen[-1]["code"]
