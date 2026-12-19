"""Skill 元数据读写：可见性、导入结果入库、启停与软删除。"""

from __future__ import annotations

import re
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError

from ...capabilities import Capability, has_capability
from ...db import SessionLocal
from ...models import Skill, now


SUMMARY_MAX_CHARS = 25
_SENTENCE_SPLIT = re.compile(r"[。！？!?；;\n]")


class SkillStoreError(ValueError):
    def __init__(self, message: str, status: int = 400, code: str | None = None):
        super().__init__(message)
        self.status = status
        self.code = code


def skill_summary(skill: Skill) -> str:
    """选择弹窗用的一句话简介：优先显式 summary，其次取描述首句并限制 25 字。"""
    raw = " ".join(str(getattr(skill, "summary", None) or skill.description or "").split())
    if not raw:
        return ""
    first = _SENTENCE_SPLIT.split(raw, maxsplit=1)[0].strip()
    text = raw if getattr(skill, "summary", None) else (first or raw)
    if len(text) <= SUMMARY_MAX_CHARS:
        return text
    return text[: SUMMARY_MAX_CHARS - 1] + "…"


def serialize_skill(skill: Skill, principal) -> dict[str, Any]:
    can_manage = (
        has_capability(principal, Capability.SKILL_PUBLIC_MANAGE)
        if skill.visibility == "public"
        else skill.owner_key == principal.owner_key
    )
    return {
        "id": skill.id,
        "name": skill.name,
        "version": skill.version,
        "description": skill.description,
        "summary": skill_summary(skill),
        "visibility": skill.visibility,
        "enabled": skill.enabled,
        "status": skill.status,
        "has_script": skill.has_script,
        "script_runtimes": skill.script_runtimes or [],
        "unsupported_scripts": skill.unsupported_scripts,
        "created_by": skill.created_by,
        "is_owner": skill.owner_key == principal.owner_key,
        "can_manage": can_manage,
        "updated_at": skill.updated_at.isoformat() if skill.updated_at else None,
    }


def list_skills(
    owner_key: str,
    *,
    visibility: str | None = None,
) -> list[Skill]:
    with SessionLocal() as db:
        query = select(Skill).where(
            Skill.status == "active",
            or_(Skill.visibility == "public", Skill.owner_key == owner_key),
        )
        if visibility in ("personal", "public"):
            query = query.where(Skill.visibility == visibility)
        rows = db.execute(query.order_by(Skill.visibility, Skill.name)).scalars().all()
        return list(rows)


def get_visible(db, skill_id: str, owner_key: str) -> Skill | None:
    return db.scalar(
        select(Skill).where(
            Skill.id == skill_id,
            Skill.status == "active",
            or_(Skill.visibility == "public", Skill.owner_key == owner_key),
        )
    )


def get_visible_enabled(db, skill_id: str, owner_key: str) -> Skill | None:
    skill = get_visible(db, skill_id, owner_key)
    return skill if skill and skill.enabled else None


def enabled_visible(db, owner_key: str) -> list[Skill]:
    return list(
        db.execute(
            select(Skill)
            .where(
                Skill.status == "active",
                Skill.enabled.is_(True),
                or_(Skill.visibility == "public", Skill.owner_key == owner_key),
            )
            .order_by(Skill.name)
        ).scalars()
    )


def set_enabled(skill_id: str, enabled: bool, principal) -> Skill:
    with SessionLocal() as db:
        skill = _manageable(db, skill_id, principal)
        skill.enabled = enabled
        skill.updated_at = now()
        db.commit()
        db.refresh(skill)
        return skill


def delete_skill(skill_id: str, principal) -> None:
    with SessionLocal() as db:
        skill = _manageable(db, skill_id, principal)
        skill.status = "deleted"
        skill.enabled = False
        skill.updated_at = now()
        db.commit()


def publish_skill(skill_id: str, principal) -> Skill:
    """管理员把自己的个人 Skill 上架为公共 Skill，所有用户和游客可见。"""
    if not has_capability(principal, Capability.SKILL_PUBLIC_MANAGE):
        raise SkillStoreError("只有管理员可以将 Skill 上架为公共", 403)
    with SessionLocal() as db:
        skill = db.get(Skill, skill_id)
        if skill is None or skill.status != "active":
            raise SkillStoreError("Skill 不存在", 404)
        if skill.visibility == "public":
            raise SkillStoreError("该 Skill 已是公共 Skill", 409)
        if skill.owner_key != principal.owner_key:
            raise SkillStoreError("只能上架自己的个人 Skill", 403)
        # 公共 Skill 的 owner_key 置空，created_by 保留发布者用于审计
        skill.visibility = "public"
        skill.owner_key = None
        skill.updated_at = now()
        try:
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            raise SkillStoreError("公共 Skill 名称已存在", 409) from exc
        db.refresh(skill)
        return skill


def _manageable(db, skill_id: str, principal) -> Skill:
    skill = db.get(Skill, skill_id)
    if skill is None or skill.status != "active":
        raise SkillStoreError("Skill 不存在", 404)
    if skill.visibility == "public":
        if not has_capability(principal, Capability.SKILL_PUBLIC_MANAGE):
            raise SkillStoreError("只有管理员可以管理公共 Skill", 403)
    elif skill.owner_key != principal.owner_key:
        raise SkillStoreError("无权管理该 Skill", 403)
    return skill


def header(skill: Skill) -> dict[str, Any]:
    return {
        "id": skill.id,
        "name": skill.name,
        "version": skill.version,
        "visibility": skill.visibility,
        "description": skill.description,
        "summary": skill_summary(skill),
        "path": f"/skills/{skill.id}/SKILL.md",
        "has_script": skill.has_script,
        "script_runtimes": skill.script_runtimes or [],
    }


def render_header_items(items: list[dict]) -> str:
    """渲染 Skill 目录 + 手动指定说明；正文不在这里。"""
    normal: list[dict] = []
    forced: list[dict] = []
    for item in items:
        if "__skill_forced__" in item:
            forced = list(item.get("__skill_forced__") or [])
        else:
            normal.append(item)
    if not normal:
        return ""
    blocks = ["[可用 Skill]"]
    for item in normal:
        scope = "个人" if item["visibility"] == "personal" else "公共"
        lines = [
            f"[Skill: {item['name']}]",
            f"范围: {scope}",
            f"版本: {item.get('version') or '未标注'}",
            f"文件: {item['path']}",
            f"说明: {item['description']}",
        ]
        if item.get("has_script"):
            runtimes = ", ".join(item.get("script_runtimes") or []) or "无"
            lines.append(
                f"脚本目录: /skills/{item['id']}/scripts/（可执行运行时：{runtimes}）"
            )
            lines.append(
                "沙箱预装: Python 3.12 / Node.js 20 / numpy / pandas / Pillow / pypdf / pdfplumber / "
                "python-docx / openpyxl / python-pptx / beautifulsoup4 / lxml / markdown / jinja2 / "
                "pyyaml / tabulate / poppler-utils；无网络，不能 pip/npm install"
            )
        blocks.append("\n".join(lines))
    if forced:
        names = "、".join(item["name"] for item in forced if item.get("name"))
        blocks.append(
            f"用户手动指定使用：{names}。回答时优先使用这些 Skill；仍以用户当前问题为准。"
        )
    else:
        blocks.append(
            "用户没有手动指定 Skill。根据用户意图判断是否命中上面某个 Skill：命中则读取其 SKILL.md 并按说明使用；不命中则正常回答，不要为了使用 Skill 强行套用。"
        )
    return "\n\n".join(blocks)
