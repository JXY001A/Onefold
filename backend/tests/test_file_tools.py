"""文件工具安全：虚拟路径、symlink、跨目录访问。"""

import os
from uuid import uuid4

import pytest

from app.config import settings
from app.db import SessionLocal
from app.models import Conversation, Skill, User
from app.services.sandbox import workspace
from app.services.sandbox.path_safety import PathSafetyError
from tests.conftest import cleanup_owner


def _seed():
    uid = str(uuid4())
    owner = f"user:{uid}"
    cid = str(uuid4())
    with SessionLocal() as db:
        db.add(User(id=uid, username=f"u{uuid4().hex[:12]}", email=f"{uuid4().hex[:8]}@x.com", password_hash="x"))
        db.add(Conversation(id=cid, owner_key=owner, title="files"))
        db.commit()
    return uid, owner, cid


def _cleanup(uid: str, owner: str, cid: str, skill_id: str | None = None):
    import shutil

    shutil.rmtree(workspace.workspace_dir(cid), ignore_errors=True)
    if skill_id:
        shutil.rmtree(workspace.skill_dir(skill_id), ignore_errors=True)
    with SessionLocal() as db:
        db.query(Conversation).filter(Conversation.id == cid).delete()
        db.query(Skill).filter(Skill.id == skill_id).delete() if skill_id else None
        db.query(User).filter(User.id == uid).delete()
        db.commit()
    cleanup_owner(owner)


def test_workspace_read_write_and_traversal_denied():
    uid, owner, cid = _seed()
    try:
        result = workspace.write_text(
            owner, cid, frozenset(), "/workspace/notes/a.txt", "hello\nworld"
        )
        assert result["bytes"] == 11
        read = workspace.read_text(owner, cid, frozenset(), "/workspace/notes/a.txt")
        assert read["total_lines"] == 2
        assert "hello" in read["content"]
        assert workspace.list_dir(owner, cid, frozenset(), "/workspace/notes")["items"][0]["name"] == "a.txt"

        for bad in ("/workspace/../etc/passwd", "/etc/passwd", "workspace/a.txt"):
            with pytest.raises(PathSafetyError):
                workspace.read_text(owner, cid, frozenset(), bad)
    finally:
        _cleanup(uid, owner, cid)


def test_symlink_inside_workspace_is_rejected():
    uid, owner, cid = _seed()
    try:
        root = workspace.workspace_dir(cid)
        root.mkdir(parents=True, exist_ok=True)
        link = root / "escape"
        os.symlink("/etc/passwd", link)
        with pytest.raises(PathSafetyError):
            workspace.read_text(owner, cid, frozenset(), "/workspace/escape")
        with pytest.raises(PathSafetyError):
            workspace.write_text(owner, cid, frozenset(), "/workspace/escape", "x")
    finally:
        _cleanup(uid, owner, cid)


def test_guest_can_read_selected_public_skill_but_not_workspace():
    owner = f"guest:{uuid4().hex[:12]}"
    cid = str(uuid4())
    skill_id = str(uuid4())
    root = settings.data_dir / "skills" / skill_id
    root.mkdir(parents=True, exist_ok=True)
    (root / "SKILL.md").write_text("public skill", encoding="utf-8")
    with SessionLocal() as db:
        db.add(Conversation(id=cid, owner_key=owner, title="guest files"))
        db.add(Skill(
            id=skill_id,
            owner_key=None,
            created_by="user:admin",
            name="public-files",
            version="v1.0.0",
            path=str(root),
            enabled=True,
            visibility="public",
            description="公共文件",
            status="active",
            has_script=False,
            script_runtimes=[],
            unsupported_scripts=0,
            size=0,
        ))
        db.commit()
    try:
        got = workspace.read_text(owner, cid, frozenset({skill_id}), f"/skills/{skill_id}/SKILL.md")
        assert "public skill" in got["content"]
        with pytest.raises(PathSafetyError):
            workspace.read_text(owner, cid, frozenset({skill_id}), "/workspace/a.txt")
        with pytest.raises(PathSafetyError):
            workspace.read_text(owner, cid, frozenset(), f"/skills/{skill_id}/SKILL.md")
    finally:
        _cleanup("", owner, cid, skill_id)


def test_list_skills_root_lists_selected_visible_skills():
    uid, owner, cid = _seed()
    skill_id = str(uuid4())
    hidden_id = str(uuid4())
    root = workspace.skill_dir(skill_id)
    root.mkdir(parents=True, exist_ok=True)
    (root / "SKILL.md").write_text("demo skill", encoding="utf-8")
    hidden_root = workspace.skill_dir(hidden_id)
    hidden_root.mkdir(parents=True, exist_ok=True)
    with SessionLocal() as db:
        for sid, name in ((skill_id, "demo"), (hidden_id, "hidden")):
            db.add(Skill(
                id=sid,
                owner_key=None,
                created_by="user:admin",
                name=name,
                version="v1.0.0",
                path=str(workspace.skill_dir(sid)),
                enabled=True,
                visibility="public",
                description="demo",
                status="active",
                has_script=False,
                script_runtimes=[],
                unsupported_scripts=0,
                size=0,
            ))
        db.commit()
    try:
        listed = workspace.list_dir(owner, cid, frozenset({skill_id}), "/skills")
        assert listed["path"] == "/skills"
        assert [row["name"] for row in listed["items"]] == [skill_id]
        # 未在当前会话可用的 skill 不暴露
        assert hidden_id not in [row["name"] for row in listed["items"]]
        assert workspace.list_dir(owner, cid, frozenset(), "/skills")["items"] == []
    finally:
        _cleanup(uid, owner, cid, skill_id)
        import shutil
        shutil.rmtree(workspace.skill_dir(hidden_id), ignore_errors=True)
        with SessionLocal() as db:
            db.query(Skill).filter(Skill.id == hidden_id).delete()
            db.commit()
