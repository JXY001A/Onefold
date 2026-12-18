"""会话工作区维护：回合临时清理、工作区 TTL、附件过期与孤儿目录回收。"""

from __future__ import annotations

import os
import time
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from app.config import settings
from app.db import SessionLocal
from app.models import Attachment, Conversation
from app.sandbox_runner.runtime_paths import cleanup_workspaces
from app.services.maintenance import (
    cleanup_expired_attachments,
    cleanup_orphan_workspaces,
    run_periodic_cleanup,
)
from app.services.sandbox import workspace


def _set_mtime(path, timestamp: float) -> None:
    for item in sorted(path.rglob("*"), reverse=True):
        os.utime(item, (timestamp, timestamp), follow_symlinks=False)
    os.utime(path, (timestamp, timestamp), follow_symlinks=False)


def test_turn_scratch_cleanup_preserves_knowledge_and_user_files(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    owner = "user:workspace-scratch"
    conv_id = str(uuid4())
    with SessionLocal() as db:
        db.add(Conversation(id=conv_id, owner_key=owner, title="scratch"))
        db.commit()
    try:
        workspace.write_text(owner, conv_id, frozenset(), "/workspace/.onefold/runs/run-1.py", "print(1)")
        workspace.write_text(owner, conv_id, frozenset(), "/workspace/.onefold/output/log.txt", "log")
        workspace.write_text(owner, conv_id, frozenset(), "/workspace/knowledge-pages/page.html", "<html>edit</html>")
        workspace.write_text(owner, conv_id, frozenset(), "/workspace/uploads/file.txt", "upload")
        workspace.write_text(owner, conv_id, frozenset(), "/workspace/artifacts/out.txt", "artifact")
        workspace.cleanup_turn_scratch(owner, conv_id)
        root = tmp_path / "workspaces" / conv_id
        assert not (root / ".onefold" / "runs").exists()
        assert not (root / ".onefold" / "output").exists()
        assert (root / "knowledge-pages" / "page.html").exists()
        assert (root / "uploads" / "file.txt").exists()
        assert (root / "artifacts" / "out.txt").exists()
    finally:
        with SessionLocal() as db:
            db.query(Conversation).filter(Conversation.id == conv_id).delete()
            db.commit()


def test_cleanup_workspaces_uses_latest_file_mtime(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    monkeypatch.setattr(settings, "sandbox_host_data_dir", "")
    root = tmp_path / "workspaces"
    old = root / "old-conv"
    recent = root / "recent-conv"
    old.mkdir(parents=True)
    recent.mkdir(parents=True)
    (old / "file.txt").write_text("old", encoding="utf-8")
    (recent / "sub").mkdir()
    (recent / "sub" / "file.txt").write_text("new", encoding="utf-8")
    old_ts = time.time() - 3 * 86400
    _set_mtime(old, old_ts)
    _set_mtime(recent, old_ts)
    recent_ts = time.time() - 10
    os.utime(recent / "sub" / "file.txt", (recent_ts, recent_ts))
    removed = cleanup_workspaces(days=1)
    assert removed == 1
    assert not old.exists()
    assert recent.exists()


def test_expired_attachments_and_orphan_workspaces_cleanup(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "data_dir", tmp_path)
    owner = "user:maintenance-test"
    conv_old = str(uuid4())
    conv_recent = str(uuid4())
    old_time = datetime.now(timezone.utc) - timedelta(days=40)
    recent_time = datetime.now(timezone.utc) - timedelta(days=1)
    attachment_ids = []
    try:
        with SessionLocal() as db:
            db.add(Conversation(id=conv_old, owner_key=owner, title="old", updated_at=old_time))
            db.add(Conversation(id=conv_recent, owner_key=owner, title="recent", updated_at=recent_time))
            db.commit()
        att_root = tmp_path / "attachments"
        for name, conv, updated in (
            ("old", conv_old, old_time),
            ("recent", conv_recent, old_time),
        ):
            att_id = str(uuid4())
            attachment_ids.append(att_id)
            folder = att_root / att_id
            folder.mkdir(parents=True)
            file_path = folder / f"{name}.txt"
            file_path.write_text(name, encoding="utf-8")
            with SessionLocal() as db:
                db.add(
                    Attachment(
                        id=att_id,
                        owner_key=owner,
                        conversation_id=conv,
                        filename=f"{name}.txt",
                        mime="text/plain",
                        size=len(name),
                        sha256="x" * 64,
                        path=str(file_path),
                        kind="file",
                        parse_status="ready",
                        created_at=old_time,
                        updated_at=updated,
                    )
                )
                db.commit()
        orphan = tmp_path / "workspaces" / "orphan-conversation"
        valid = tmp_path / "workspaces" / conv_recent
        orphan.mkdir(parents=True)
        valid.mkdir(parents=True)
        (orphan / "a.txt").write_text("orphan", encoding="utf-8")
        (valid / "a.txt").write_text("valid", encoding="utf-8")
        _set_mtime(orphan, time.time() - 2 * 86400)

        result = run_periodic_cleanup()
        assert result["attachments"] >= 1
        assert result["orphan_workspaces"] >= 1
        with SessionLocal() as db:
            assert db.get(Attachment, attachment_ids[0]) is None
            assert db.get(Attachment, attachment_ids[1]) is not None
        assert not (att_root / attachment_ids[0]).exists()
        assert (att_root / attachment_ids[1]).exists()
        assert not orphan.exists()
        assert valid.exists()
    finally:
        with SessionLocal() as db:
            if attachment_ids:
                db.query(Attachment).filter(Attachment.id.in_(attachment_ids)).delete(synchronize_session=False)
            db.query(Conversation).filter(Conversation.id.in_([conv_old, conv_recent])).delete(synchronize_session=False)
            db.commit()
