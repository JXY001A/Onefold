"""工作区文件预览：FileRef、inline/download 接口与安全边界。"""

from __future__ import annotations

from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import delete

from app.agent.tools.filesystem_tool import run_write_file
from app.api.chat.files import get_workspace_file
from app.api.core.deps import Principal
from app.config import settings
from app.db import SessionLocal
from app.models import Conversation
from app.roles import OwnerKind
from app.services.files.refs import build_file_ref, preview_kind
from app.services.sandbox import workspace


def _cleanup(conversation_id: str) -> None:
    with SessionLocal() as db:
        db.execute(delete(Conversation).where(Conversation.id == conversation_id))
        db.commit()


def test_file_ref_and_preview_kind():
    ref = build_file_ref("cid-1", "/workspace/jxy resume.html", 5011)
    assert ref["source"] == "workspace"
    assert ref["preview_kind"] == "html"
    assert ref["preview_url"].endswith("?inline=1")
    assert ref["download_url"].endswith("?download=1")
    assert "%20" in ref["preview_url"]
    assert preview_kind("main.py") == "code"
    assert preview_kind("resume.pdf") == "pdf"
    assert preview_kind("image.png") == "image"
    assert preview_kind("archive.zip") == "other"


@pytest.mark.asyncio
async def test_write_file_returns_previewable_file_ref(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    owner = "user:file-test"
    conv_id = str(uuid4())
    with SessionLocal() as db:
        db.add(Conversation(id=conv_id, owner_key=owner, title="file-test"))
        db.commit()
    scope = SimpleNamespace(owner_key=owner, conversation_id=conv_id, skill_ids=frozenset())
    try:
        text, summary, ok, error, data = await run_write_file(
            {"path": "/workspace/jxy-resume.html", "content": "<h1>resume</h1>"},
            scope,
        )
        assert ok is True and error is None
        assert data["created"] is True
        assert data["files"][0]["id"] == f"workspace:{conv_id}:/workspace/jxy-resume.html"
        assert data["files"][0]["preview_kind"] == "html"
        assert data["files"][0]["op"] == "created"

        _text, _summary, ok, _error, data = await run_write_file(
            {"path": "/workspace/jxy-resume.html", "content": "<h1>v2</h1>"},
            scope,
        )
        assert ok is True
        assert data["files"][0]["op"] == "modified"
    finally:
        _cleanup(conv_id)


def test_workspace_preview_api_scopes_and_sets_headers(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    owner = "user:file-api-test"
    conv_id = str(uuid4())
    with SessionLocal() as db:
        db.add(Conversation(id=conv_id, owner_key=owner, title="file-api"))
        db.commit()
    workspace.write_text(owner, conv_id, frozenset(), "/workspace/report.html", "<h1>ok</h1>")
    principal = Principal(OwnerKind.USER, "file-api-test", "member")
    try:
        res = get_workspace_file(conv_id, "report.html", 1, 0, principal)
        assert res.media_type == "text/html"
        assert res.headers["x-content-type-options"] == "nosniff"
        assert res.headers["cache-control"] == "no-store"
        assert "sandbox" in res.headers["content-security-policy"]

        download = get_workspace_file(conv_id, "report.html", 0, 1, principal)
        assert download.headers["content-disposition"].startswith("attachment")

        with pytest.raises(HTTPException):
            get_workspace_file(conv_id, ".onefold/runs/x.py", 1, 0, principal)
        with pytest.raises(HTTPException):
            get_workspace_file(str(uuid4()), "report.html", 1, 0, principal)
    finally:
        _cleanup(conv_id)


def test_workspace_snapshot_excludes_internal_dirs(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    owner = "user:snapshot-test"
    conv_id = str(uuid4())
    with SessionLocal() as db:
        db.add(Conversation(id=conv_id, owner_key=owner, title="snapshot"))
        db.commit()
    try:
        workspace.write_text(owner, conv_id, frozenset(), "/workspace/a.py", "print(1)")
        workspace.write_text(owner, conv_id, frozenset(), "/workspace/.onefold/runs/x.py", "x")
        workspace.write_text(owner, conv_id, frozenset(), "/workspace/artifacts/out.txt", "x")
        snap = workspace.snapshot_files(owner, conv_id)
        assert "/workspace/a.py" in snap
        assert "/workspace/.onefold/runs/x.py" not in snap
        assert "/workspace/artifacts/out.txt" not in snap
    finally:
        _cleanup(conv_id)


@pytest.mark.asyncio
async def test_run_code_detects_workspace_generated_files(tmp_path, monkeypatch):
    from app.agent.tools import sandbox_tool

    monkeypatch.setattr(settings, "data_dir", tmp_path)
    owner = "user:file-code-test"
    conv_id = str(uuid4())
    with SessionLocal() as db:
        db.add(Conversation(id=conv_id, owner_key=owner, title="code-files"))
        db.commit()
    scope = SimpleNamespace(
        owner_key=owner, conversation_id=conv_id, skill_ids=frozenset(), run_id=None
    )

    async def fake_execute(_payload):
        workspace.write_text(owner, conv_id, frozenset(), "/workspace/report.pdf", "%PDF")
        return {
            "ok": True, "exit_code": 0, "stdout": "", "stderr": "",
            "duration_ms": 1, "artifacts": [],
        }

    monkeypatch.setattr(sandbox_tool.client, "execute", fake_execute)
    try:
        _text, _status, ok, _error, data = await sandbox_tool.run_code(
            {"language": "python", "code": "print(1)"}, scope
        )
        assert ok is True
        names = {item["name"]: item for item in data["files"]}
        assert "report.pdf" in names
        assert names["report.pdf"]["preview_kind"] == "pdf"
        assert names["report.pdf"]["op"] == "created"
    finally:
        _cleanup(conv_id)
