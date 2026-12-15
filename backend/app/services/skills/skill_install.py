"""Skill 安装入库：个人 Skill 额度与并发保护。"""

from sqlalchemy import func, select, text as sql_text
from sqlalchemy.exc import IntegrityError

from ...config import settings
from ...db import SessionLocal
from ...models import Skill, now
from ...roles import is_admin
from .skill_store import SkillStoreError


def count_personal(owner_key: str) -> int:
    with SessionLocal() as db:
        return int(
            db.scalar(
                select(func.count(Skill.id)).where(
                    Skill.owner_key == owner_key,
                    Skill.visibility == "personal",
                    Skill.status == "active",
                )
            )
            or 0
        )


def create_imported_locked(
    skill_id: str,
    package: dict,
    *,
    visibility: str,
    owner_key: str,
    role: str,
) -> Skill:
    """配额检查 + 入库同事务；个人 Skill 用 advisory lock 防并发超限。"""
    with SessionLocal() as db:
        if visibility == "personal" and not is_admin(role):
            db.execute(
                sql_text("SELECT pg_advisory_xact_lock(hashtext(:key))"),
                {"key": owner_key},
            )
            used = int(
                db.scalar(
                    select(func.count(Skill.id)).where(
                        Skill.owner_key == owner_key,
                        Skill.visibility == "personal",
                        Skill.status == "active",
                    )
                )
                or 0
            )
            if used >= settings.skills_personal_max:
                raise SkillStoreError(
                    f"个人 Skill 已达 {settings.skills_personal_max} 个上限，请先删除不用的 Skill",
                    403,
                    "skill_personal_limit",
                )
        skill = _skill_row(skill_id, package, visibility, owner_key)
        try:
            db.add(skill)
            db.commit()
            db.refresh(skill)
            return skill
        except IntegrityError as exc:
            db.rollback()
            label = "公共 Skill 名称已存在" if visibility == "public" else "你的同名 Skill 已存在"
            raise SkillStoreError(label, 409) from exc


def _skill_row(skill_id: str, package: dict, visibility: str, owner_key: str) -> Skill:
    now_value = now()
    return Skill(
        id=skill_id,
        owner_key=owner_key if visibility == "personal" else None,
        created_by=owner_key,
        name=package["name"],
        version=package.get("version"),
        path=package["path"],
        enabled=True,
        visibility=visibility,
        description=package["description"],
        summary=package.get("summary"),
        status="active",
        has_script=package["has_script"],
        script_runtimes=package["script_runtimes"],
        unsupported_scripts=package["unsupported_scripts"],
        content_hash=package["content_hash"],
        size=package["size"],
        created_at=now_value,
        updated_at=now_value,
    )
