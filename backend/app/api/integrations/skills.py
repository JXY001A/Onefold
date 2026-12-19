"""Skill 目录：个人/公共两层、导入、启停与软删除。"""

from pathlib import Path
from shutil import rmtree
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from app.capabilities import Capability, has_capability
from app.config import settings
from app.roles import OwnerKind
from app.services.skills import (
    GitHubImportError,
    SkillImportError,
    SkillStoreError,
    create_imported_locked,
    delete_skill,
    import_package,
    install_from_github,
    list_skills,
    publish_skill,
    serialize_skill,
    set_enabled,
)
from ..core.deps import Principal, current_principal

router = APIRouter()


class ToggleIn(BaseModel):
    enabled: bool


class GitHubImportIn(BaseModel):
    url: str
    visibility: str = "personal"


def _raise(exc: Exception) -> None:
    if isinstance(exc, SkillStoreError):
        headers = {"X-Onefold-Code": exc.code} if exc.code else None
        raise HTTPException(exc.status, str(exc), headers=headers)
    if isinstance(exc, (SkillImportError, GitHubImportError)):
        raise HTTPException(400, str(exc))
    raise exc


@router.get("")
def list_skill_catalog(
    visibility: str = "all",
    principal: Principal = Depends(current_principal),
):
    if visibility not in ("all", "personal", "public"):
        raise HTTPException(400, "visibility 只能是 all/personal/public")
    rows = list_skills(
        principal.owner_key,
        visibility=None if visibility == "all" else visibility,
    )
    return [serialize_skill(skill, principal) for skill in rows]


@router.post("/import", status_code=201)
async def import_skill(
    file: UploadFile = File(...),
    visibility: str = Form("personal"),
    principal: Principal = Depends(current_principal),
):
    if principal.kind == OwnerKind.GUEST:
        raise HTTPException(403, "登录后才能导入 Skill")
    if visibility not in ("personal", "public"):
        raise HTTPException(400, "visibility 只能是 personal/public")
    if visibility == "public" and not has_capability(principal, Capability.SKILL_PUBLIC_MANAGE):
        raise HTTPException(403, "只有管理员可以发布公共 Skill")

    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in (".md", ".markdown", ".zip"):
        raise HTTPException(415, "只支持 .md 或 .zip")
    limit = (
        settings.skills_import_max_mb * 1024 * 1024
        if suffix == ".zip"
        else settings.skills_file_max_kb * 1024
    )
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(413, "Skill 文件超过大小限制")

    skill_id = str(uuid4())
    package_path: str | None = None
    try:
        package = import_package(data, file.filename or "SKILL.md", skill_id)
        package_path = package["path"]
        skill = create_imported_locked(
            skill_id,
            package,
            visibility=visibility,
            owner_key=principal.owner_key,
            role=principal.role,
        )
        return serialize_skill(skill, principal)
    except Exception as exc:  # noqa: BLE001 - 统一转 HTTP 文案
        if package_path:
            rmtree(package_path, ignore_errors=True)
        _raise(exc)


@router.post("/import/github", status_code=201)
async def import_skill_from_github(
    body: GitHubImportIn,
    principal: Principal = Depends(current_principal),
):
    if principal.kind == OwnerKind.GUEST:
        raise HTTPException(403, "注册或登录成为正式用户后才能安装 Skill")
    if body.visibility == "public" and not has_capability(
        principal, Capability.SKILL_PUBLIC_MANAGE
    ):
        raise HTTPException(403, "只有管理员可以发布公共 Skill")
    try:
        skill, _ = await install_from_github(
            body.url,
            owner_key=principal.owner_key,
            role=principal.role,
            visibility=body.visibility,
        )
        return serialize_skill(skill, principal)
    except Exception as exc:  # noqa: BLE001
        _raise(exc)


@router.post("/{skill_id}/publish")
def publish_personal_skill(
    skill_id: str,
    principal: Principal = Depends(current_principal),
):
    """管理员将个人 Skill 上架为公共 Skill。"""
    try:
        skill = publish_skill(skill_id, principal)
        return serialize_skill(skill, principal)
    except Exception as exc:  # noqa: BLE001
        _raise(exc)


@router.patch("/{skill_id}")
def toggle_skill(
    skill_id: str,
    body: ToggleIn,
    principal: Principal = Depends(current_principal),
):
    try:
        skill = set_enabled(skill_id, body.enabled, principal)
        return serialize_skill(skill, principal)
    except Exception as exc:  # noqa: BLE001
        _raise(exc)


@router.delete("/{skill_id}")
def remove_skill(skill_id: str, principal: Principal = Depends(current_principal)):
    try:
        delete_skill(skill_id, principal)
        return {"ok": True}
    except Exception as exc:  # noqa: BLE001
        _raise(exc)
