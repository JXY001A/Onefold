"""Artifact 登记与预览：workspace 产物复制、去重、owner 隔离、inline 下载。"""

from __future__ import annotations

from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import delete

from app.config import settings
from app.db import SessionLocal
from app.main import app
from app.models import Artifact
from app.services.artifacts.store import register_artifacts
from app.services.documents.document_store import list_owned, remove_document


def _cleanup_artifacts(owner: str) -> None:
    with SessionLocal() as db:
        db.execute(delete(Artifact).where(Artifact.owner_key == owner))
        db.commit()


def _cleanup_docs(owner: str) -> None:
    with SessionLocal() as db:
        for doc in list_owned(db, owner):
            remove_document(db, doc)
        db.commit()


def test_register_artifacts_copies_and_dedupes(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    owner = f"user:{uuid4().hex[:8]}"
    conversation_id = str(uuid4())
    workspace = tmp_path / "workspaces" / conversation_id
    artifacts_dir = workspace / "artifacts"
    artifacts_dir.mkdir(parents=True)
    (artifacts_dir / "report.md").write_text("# 报告\n内容", encoding="utf-8")
    try:
        items = [{"path": "report.md", "mime": "text/markdown"}]
        first = register_artifacts(
            owner_key=owner,
            conversation_id=conversation_id,
            run_id=str(uuid4()),
            items=items,
        )
        assert len(first) == 1
        assert first[0]["name"] == "report.md"
        assert first[0]["mime"] == "text/markdown"
        stored = tmp_path / "artifacts" / first[0]["id"] / "report.md"
        assert stored.read_text(encoding="utf-8") == "# 报告\n内容"

        second = register_artifacts(
            owner_key=owner,
            conversation_id=conversation_id,
            run_id=str(uuid4()),
            items=items,
        )
        assert second[0]["id"] == first[0]["id"]
        assert len(list((tmp_path / "artifacts").iterdir())) == 1
    finally:
        _cleanup_artifacts(owner)


def test_artifact_preview_is_owner_scoped(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    with TestClient(app) as client:
        assert client.post("/api/auth/guest").status_code == 200
        owner = f"guest:{client.cookies['guest_id']}"
        conversation_id = str(uuid4())
        artifacts_dir = tmp_path / "workspaces" / conversation_id / "artifacts"
        artifacts_dir.mkdir(parents=True)
        (artifacts_dir / "note.txt").write_text("预览内容", encoding="utf-8")
        try:
            [artifact] = register_artifacts(
                owner_key=owner,
                conversation_id=conversation_id,
                run_id=str(uuid4()),
                items=[{"path": "note.txt", "mime": "text/plain"}],
            )
            res = client.get(f"/api/artifacts/{artifact['id']}?inline=1")
            assert res.status_code == 200
            assert res.text == "预览内容"
            assert res.headers["content-disposition"].startswith("inline")
            assert res.headers["x-content-type-options"] == "nosniff"

            head = client.head(f"/api/artifacts/{artifact['id']}?inline=1")
            assert head.status_code == 200
            assert head.headers["content-type"].startswith("text/plain")
            assert head.content == b""
            expired = client.head(f"/api/artifacts/{artifact['id']}?inline=1")
            assert expired.status_code == 200

            with TestClient(app) as other:
                denied = other.get(f"/api/artifacts/{artifact['id']}")
            assert denied.status_code in (401, 404)
        finally:
            _cleanup_artifacts(owner)


def test_document_content_supports_inline_preview():
    with TestClient(app) as client:
        assert client.post("/api/auth/guest").status_code == 200
        owner = f"guest:{client.cookies['guest_id']}"
        try:
            upload = client.post(
                "/api/documents",
                files={"file": ("preview.txt", b"hello preview", "text/plain")},
            )
            assert upload.status_code == 200, upload.text
            doc_id = upload.json()["id"]
            assert upload.json()["mime"] == "text/plain"

            res = client.get(f"/api/documents/{doc_id}/content?inline=1")
            assert res.status_code == 200
            assert res.text == "hello preview"
            assert res.headers["content-disposition"].startswith("inline")

            head = client.head(f"/api/documents/{doc_id}/content?inline=1")
            assert head.status_code == 200
            assert head.content == b""

            with TestClient(app) as other:
                denied = other.get(f"/api/documents/{doc_id}/content")
            assert denied.status_code in (401, 404)
        finally:
            _cleanup_docs(owner)
