"""Skill 目录：个人/公共权限、导入安全与会话选择缓存。"""

from __future__ import annotations

import io
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import jwt
from fastapi.testclient import TestClient
from sqlalchemy import delete

from app.config import settings
from app.db import SessionLocal
from app.main import app
from app.models import Conversation, ConversationSkill, ConversationSkillChange, Skill, User
from app.services.skills import (
    advance,
    initialize,
    pending,
    snapshot,
    sync_selection,
)
from tests.conftest import cleanup_owner


def _md(name: str, description: str = "测试技能") -> bytes:
    return f"---\nname: {name}\ndescription: {description}\nversion: v1.0.0\n---\n# 说明\n".encode()


def _user(role: str = "member"):
    uid = str(uuid4())
    with SessionLocal() as db:
        db.add(User(
            id=uid,
            username=f"u{uuid4().hex[:12]}",
            email=f"{uuid4().hex[:12]}@example.com",
            password_hash="x",
            role=role,
            status="active",
        ))
        db.commit()
    issued = datetime.now(timezone.utc)
    token = jwt.encode(
        {"sub": uid, "iat": issued, "exp": issued + timedelta(hours=1)},
        settings.jwt_secret,
        algorithm="HS256",
    )
    return uid, token


def _client(uid: str | None = None, token: str | None = None) -> TestClient:
    client = TestClient(app)
    if uid and token:
        client.cookies.set("access_token", token)
    return client


def _cleanup(owner: str, skill_ids: list[str] | None = None, conv_ids: list[str] | None = None):
    with SessionLocal() as db:
        if conv_ids:
            db.execute(delete(ConversationSkill).where(ConversationSkill.conversation_id.in_(conv_ids)))
            db.execute(delete(ConversationSkillChange).where(ConversationSkillChange.conversation_id.in_(conv_ids)))
            db.execute(delete(Conversation).where(Conversation.id.in_(conv_ids)))
        rows = db.query(Skill).filter((Skill.owner_key == owner) | (Skill.created_by == owner)).all()
        paths = [row.path for row in rows]
        db.query(Skill).filter((Skill.owner_key == owner) | (Skill.created_by == owner)).delete()
        db.commit()
    for path in paths:
        import shutil
        shutil.rmtree(path, ignore_errors=True)
    cleanup_owner(owner)
    with SessionLocal() as db:
        db.query(User).filter(User.id == owner.removeprefix("user:")).delete()
        db.commit()


def test_skill_visibility_and_admin_public_import():
    member_id, member_token = _user()
    admin_id, admin_token = _user("admin")
    member = _client(member_id, member_token)
    admin = _client(admin_id, admin_token)
    member_owner = f"user:{member_id}"
    admin_owner = f"user:{admin_id}"
    skill_ids: list[str] = []
    try:
        personal = member.post(
            "/api/skills/import",
            files={"file": ("SKILL.md", _md("member-skill"), "text/markdown")},
            data={"visibility": "personal"},
        )
        assert personal.status_code == 201, personal.text
        skill_ids.append(personal.json()["id"])

        public_denied = member.post(
            "/api/skills/import",
            files={"file": ("SKILL.md", _md("member-public"), "text/markdown")},
            data={"visibility": "public"},
        )
        assert public_denied.status_code == 403

        public = admin.post(
            "/api/skills/import",
            files={"file": ("SKILL.md", _md("admin-public"), "text/markdown")},
            data={"visibility": "public"},
        )
        assert public.status_code == 201, public.text
        skill_ids.append(public.json()["id"])

        member_names = {s["name"] for s in member.get("/api/skills").json()}
        assert {"admin-public", "member-skill"} <= member_names
        guest = _client()
        assert guest.post("/api/auth/guest").status_code == 200
        guest_names = {s["name"] for s in guest.get("/api/skills").json()}
        assert "admin-public" in guest_names
        assert "member-skill" not in guest_names
        assert guest.post(
            "/api/skills/import",
            files={"file": ("SKILL.md", _md("guest-skill"), "text/markdown")},
            data={"visibility": "personal"},
        ).status_code == 403

        public_id = public.json()["id"]
        assert member.patch(f"/api/skills/{public_id}", json={"enabled": False}).status_code == 403
        assert admin.patch(f"/api/skills/{public_id}", json={"enabled": False}).status_code == 200
        assert admin.delete(f"/api/skills/{public_id}").status_code == 200
    finally:
        _cleanup(member_owner, skill_ids)
        _cleanup(admin_owner)
        with SessionLocal() as db:
            db.query(User).filter(User.id.in_([member_id, admin_id])).delete()
            db.commit()


def test_admin_publishes_personal_skill_to_public():
    admin_id, admin_token = _user("admin")
    member_id, member_token = _user()
    admin = _client(admin_id, admin_token)
    member = _client(member_id, member_token)
    admin_owner = f"user:{admin_id}"
    member_owner = f"user:{member_id}"
    skill_ids: list[str] = []
    try:
        created = admin.post(
            "/api/skills/import",
            files={"file": ("SKILL.md", _md("personal-to-public"), "text/markdown")},
            data={"visibility": "personal"},
        )
        assert created.status_code == 201, created.text
        skill_id = created.json()["id"]
        skill_ids.append(skill_id)
        assert created.json()["visibility"] == "personal"
        assert created.json()["is_owner"] is True

        # 普通成员不能上架公共
        denied = member.post(f"/api/skills/{skill_id}/publish")
        assert denied.status_code == 403

        # 管理员上架后进入公共目录，普通用户与游客均可见
        published = admin.post(f"/api/skills/{skill_id}/publish")
        assert published.status_code == 200, published.text
        body = published.json()
        assert body["visibility"] == "public"
        assert body["can_manage"] is True
        assert body["is_owner"] is False
        assert any(s["id"] == skill_id for s in member.get("/api/skills?visibility=public").json())
        with TestClient(app) as guest:
            assert guest.post("/api/auth/guest").status_code == 200
            assert any(s["id"] == skill_id for s in guest.get("/api/skills").json())
        # 重复上架应提示已是公共
        again = admin.post(f"/api/skills/{skill_id}/publish")
        assert again.status_code == 409
    finally:
        _cleanup(member_owner)
        _cleanup(admin_owner)
        with SessionLocal() as db:
            db.query(User).filter(User.id.in_([admin_id, member_id])).delete()
            db.commit()


def test_import_rejects_zip_traversal_and_detects_runtimes():
    uid, token = _user()
    owner = f"user:{uid}"
    client = _client(uid, token)
    ids: list[str] = []
    try:
        bad = io.BytesIO()
        with zipfile.ZipFile(bad, "w") as zf:
            zf.writestr("../evil.md", "x")
            zf.writestr("SKILL.md", _md("bad-zip"))
        res = client.post(
            "/api/skills/import",
            files={"file": ("bad.zip", bad.getvalue(), "application/zip")},
            data={"visibility": "personal"},
        )
        assert res.status_code == 400

        good = io.BytesIO()
        with zipfile.ZipFile(good, "w") as zf:
            zf.writestr("SKILL.md", _md("script-skill"))
            zf.writestr("scripts/run.py", "print('ok')")
            zf.writestr("scripts/run.mjs", "console.log('ok')")
            zf.writestr("scripts/run.rb", "puts 'x'")
        res = client.post(
            "/api/skills/import",
            files={"file": ("good.zip", good.getvalue(), "application/zip")},
            data={"visibility": "personal"},
        )
        assert res.status_code == 201, res.text
        body = res.json()
        ids.append(body["id"])
        assert body["has_script"] is True
        assert body["script_runtimes"] == ["node", "python"]
        assert body["unsupported_scripts"] == 1
    finally:
        _cleanup(owner, ids)


def test_conversation_skill_snapshot_and_delta_do_not_rewrite_prefix():
    uid, _ = _user()
    owner = f"user:{uid}"
    cid = str(uuid4())
    ids = [str(uuid4()), str(uuid4())]
    with SessionLocal() as db:
        db.add(Conversation(id=cid, owner_key=owner, title="skill test"))
        for idx, skill_id in enumerate(ids):
            db.add(Skill(
                id=skill_id,
                owner_key=owner,
                created_by=owner,
                name=f"skill-{idx}",
                version="v1.0.0",
                path=str(settings.data_dir / "skills" / skill_id),
                enabled=True,
                visibility="personal",
                description=f"说明 {idx}",
                status="active",
                has_script=False,
                script_runtimes=[],
                unsupported_scripts=0,
                size=0,
            ))
        db.commit()
    try:
        initialize(cid, owner, None)
        first, ids0 = snapshot(cid, owner)
        assert "skill-0" in first and "skill-1" in first
        assert "用户没有手动指定 Skill" in first
        # 公共 Skill 可能同时存在（如管理员已发布），这里只断言测试创建的个人 Skill 均可用
        assert set(ids) <= set(ids0)

        result = sync_selection(cid, owner, [ids[0]])
        assert result["added"] == [ids[0]]
        assert result["removed"] == []
        second, ids1 = snapshot(cid, owner)
        assert second == first
        assert ids1 == ids0
        text, seq = pending(cid, owner)
        assert "用户手动指定使用 Skill：skill-0" in text
        assert seq > 0

        advance(cid, owner, seq)
        assert pending(cid, owner) == ("", seq)
        sync_selection(cid, owner, [])
        assert "用户取消手动指定 Skill：skill-0" in pending(cid, owner)[0]
        with SessionLocal() as db:
            conv = db.get(Conversation, cid)
            names = [item.get("name") for item in conv.skills_snapshot if item.get("name")]
            assert {"skill-0", "skill-1"} <= set(names)
    finally:
        _cleanup(owner, ids, [cid])


def test_guest_can_select_public_skill_but_cannot_manage():
    with TestClient(app) as guest:
        assert guest.post("/api/auth/guest").status_code == 200
        guest_id = guest.cookies["guest_id"]
        guest_owner = f"guest:{guest_id}"
        admin_id, admin_token = _user("admin")
        admin = _client(admin_id, admin_token)
        skill_id = None
        try:
            res = admin.post(
                "/api/skills/import",
                files={"file": ("SKILL.md", _md("guest-usable"), "text/markdown")},
                data={"visibility": "public"},
            )
            assert res.status_code == 201, res.text
            skill_id = res.json()["id"]
            with SessionLocal() as db:
                db.add(Conversation(id="guest-skill-conv", owner_key=guest_owner, title="guest"))
                db.commit()
            got = guest.get("/api/conversations/guest-skill-conv/skills")
            assert got.status_code == 200
            assert got.json()["initialized"] is False
            assert any(s["name"] == "guest-usable" for s in got.json()["available"])
            assert guest.put(
                "/api/conversations/guest-skill-conv/skills",
                json={"skill_ids": [skill_id]},
            ).status_code == 200
            assert guest.patch(f"/api/skills/{skill_id}", json={"enabled": False}).status_code == 403
        finally:
            _cleanup(guest_owner, [skill_id] if skill_id else [], ["guest-skill-conv"])
            _cleanup(f"user:{admin_id}")
            with SessionLocal() as db:
                db.query(User).filter(User.id == admin_id).delete()
                db.commit()


def test_skill_summary_prefers_short_description_and_clips_fallback():
    from types import SimpleNamespace

    from app.services.skills.skill_store import SUMMARY_MAX_CHARS, skill_summary

    uid, token = _user()
    owner = f"user:{uid}"
    client = _client(uid, token)
    ids: list[str] = []
    try:
        md = (
            "---\nname: summary-demo\ndescription: 很长的原始说明。第二段\n"
            "short_description: 高度提炼的核心能力\nversion: v1.0.0\n---\n# 说明\n"
        ).encode()
        res = client.post(
            "/api/skills/import",
            files={"file": ("SKILL.md", md, "text/markdown")},
            data={"visibility": "personal"},
        )
        assert res.status_code == 201, res.text
        body = res.json()
        ids.append(body["id"])
        assert body["summary"] == "高度提炼的核心能力"

        clipped = skill_summary(
            SimpleNamespace(summary=None, description="一" * 40)
        )
        assert len(clipped) == SUMMARY_MAX_CHARS
        assert clipped.endswith("…")
    finally:
        _cleanup(owner, ids)


def test_prompt_order_places_skill_before_memory_and_delta_at_tail():
    from app.agent.context.context import build_messages

    messages = build_messages(
        "当前问题",
        skill_text="SKILL",
        memory_text="MEM",
        rag_chunks=[{"id": "c1", "text": "文档", "filename": "a.pdf", "page": 1}],
        memory_delta_text="MD",
        skill_delta_text="SD",
    )
    kinds = [m.get("_kind") for m in messages if m.get("_note")]
    assert kinds == ["skill", "user_memory", "document_refs", "memory_update", "skill_update"]
    assert messages[-1] == {"role": "user", "content": "当前问题"}
