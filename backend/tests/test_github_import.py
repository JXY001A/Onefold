"""GitHub Skill 安装：URL、tar 定位、配额与 Agent 拦截。"""

from __future__ import annotations

import asyncio
import io
import tarfile
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest

from app.agent.tools import skill_install_tool
from app.config import settings
from app.db import SessionLocal
from app.models import Skill
from app.services.skills import install_from_github
from app.services.skills import github_import
from app.services.skills.github_import import find_skill_dir, parse_github_url
from app.services.skills.skill_import import _metadata, import_tar_package
from app.services.skills.skill_archive import SkillImportError
from app.services.skills.skill_store import SkillStoreError
from tests.conftest import cleanup_owner


def _tar(files: dict[str, str]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as archive:
        for name, text in files.items():
            data = text.encode()
            info = tarfile.TarInfo(name)
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))
    return buf.getvalue()


def _md(name: str) -> str:
    return f"---\nname: {name}\ndescription: 测试\n---\n# Test\n"


def test_skill_description_allows_800_chars():
    meta, _ = _metadata(f"---\nname: long-desc\ndescription: {'字' * 800}\n---\n# Test\n")
    assert len(meta["description"]) == 800
    with pytest.raises(SkillImportError) as exc:
        _metadata(f"---\nname: long-desc\ndescription: {'字' * 801}\n---\n# Test\n")
    assert "800" in str(exc.value)


def test_parse_url_variants():
    assert parse_github_url("https://github.com/a/b")["subdir"] is None
    tree = parse_github_url("https://github.com/a/b/tree/main/skills/foo")
    assert tree == {"owner": "a", "repo": "b", "ref": "main", "subdir": "skills/foo"}
    blob = parse_github_url("https://github.com/a/b/blob/main/skills/foo/SKILL.md")
    assert blob["subdir"] == "skills/foo"
    with pytest.raises(Exception):
        parse_github_url("https://example.com/a/b")


def test_find_skill_dir_root_and_multiple_candidates():
    root = _tar({"repo-main/SKILL.md": _md("root"), "repo-main/scripts/a.py": "x"})
    assert find_skill_dir(root, None) == ""
    nested = _tar({"repo-main/skills/foo/SKILL.md": _md("foo")})
    assert find_skill_dir(nested, None) == "skills/foo"
    multiple = _tar({
        "repo-main/skills/a/SKILL.md": _md("a"),
        "repo-main/skills/b/SKILL.md": _md("b"),
    })
    with pytest.raises(Exception):
        find_skill_dir(multiple, None)


def test_import_tar_package_root_and_subdir():
    data = _tar({"repo-main/SKILL.md": _md("tar-root"), "repo-main/scripts/a.py": "print(1)"})
    sid = str(uuid4())
    try:
        pkg = import_tar_package(data, sid, "")
        assert pkg["name"] == "tar-root"
        assert pkg["has_script"] is True
        assert pkg["script_runtimes"] == ["python"]
    finally:
        import shutil
        shutil.rmtree(Path("data/skills") / sid, ignore_errors=True)


@pytest.mark.asyncio
async def test_install_from_github_uses_download_and_quota(monkeypatch):
    owner = f"user:{uuid4()}"
    data = _tar({"repo-main/SKILL.md": _md("github-skill")})
    async def fake_download(*_args):
        return data
    monkeypatch.setattr(github_import, "download_repo", fake_download)
    try:
        skill, sub = await install_from_github(
            "https://github.com/acme/skill", owner_key=owner, role="member"
        )
        assert skill.name == "github-skill"
        assert sub == ""
        with SessionLocal() as db:
            assert db.get(Skill, skill.id).owner_key == owner
    finally:
        _cleanup(owner)


@pytest.mark.asyncio
async def test_personal_limit_and_admin_bypass(monkeypatch):
    owner = f"user:{uuid4()}"
    data = _tar({"repo-main/SKILL.md": _md("over-limit")})
    async def fake_download(*_args):
        return data
    monkeypatch.setattr(github_import, "download_repo", fake_download)
    try:
        with SessionLocal() as db:
            for index in range(settings.skills_personal_max):
                db.add(Skill(
                    id=str(uuid4()), owner_key=owner, created_by=owner,
                    name=f"old-{index}", path="/tmp/old", enabled=True,
                    visibility="personal", description="old", status="active",
                    has_script=False, script_runtimes=[], unsupported_scripts=0, size=0,
                ))
            db.commit()
        with pytest.raises(SkillStoreError) as exc:
            await install_from_github("https://github.com/acme/skill", owner_key=owner, role="member")
        assert exc.value.code == "skill_personal_limit"
        skill, _ = await install_from_github(
            "https://github.com/acme/skill", owner_key=owner, role="admin"
        )
        assert skill.name == "over-limit"
    finally:
        _cleanup(owner)


def test_guest_install_tool_is_intercepted():
    scope = SimpleNamespace(owner_key="guest:g", conversation_id="c", role="guest", skill_ids=frozenset())
    text, summary, ok, code, _ = asyncio.run(
        skill_install_tool.run_install_github_skill({"url": "https://github.com/a/b"}, scope)
    )
    assert ok is False
    assert code == "guest_skill_install"
    assert "注册" in text or "登录" in text


def _cleanup(owner: str):
    with SessionLocal() as db:
        rows = db.query(Skill).filter(Skill.owner_key == owner).all()
        paths = [row.path for row in rows if row.path.startswith("data/skills/")]
        db.query(Skill).filter(Skill.owner_key == owner).delete()
        db.commit()
    import shutil
    for path in paths:
        shutil.rmtree(path, ignore_errors=True)
    cleanup_owner(owner)


@pytest.mark.asyncio
async def test_install_tool_auto_adds_to_current_conversation(monkeypatch):
    async def fake_install(*_args, **_kwargs):
        return SimpleNamespace(id="new-skill", name="new-skill"), ""

    seen = {}
    monkeypatch.setattr(skill_install_tool, "install_from_github", fake_install)
    monkeypatch.setattr(skill_install_tool, "list_selected", lambda *_: [SimpleNamespace(id="old-skill")])
    monkeypatch.setattr(
        skill_install_tool,
        "sync_selection",
        lambda conv, owner, ids: seen.update({"ids": ids}),
    )
    scope = SimpleNamespace(
        owner_key="user:installer",
        conversation_id="conv-installer",
        role="member",
        skill_ids=frozenset({"old-skill"}),
    )
    text, _, ok, _, data = await skill_install_tool.run_install_github_skill(
        {"url": "https://github.com/acme/skill"}, scope
    )
    assert ok is True
    assert data["added"] is True
    assert data["path"] == "/skills/new-skill/SKILL.md"
    assert seen["ids"] == ["old-skill", "new-skill"]
    assert "下一轮" in text
    assert "/skills/new-skill/SKILL.md" in text
    assert scope.skill_ids == frozenset({"old-skill", "new-skill"})
