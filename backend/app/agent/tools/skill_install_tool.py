"""Agent 安装 GitHub Skill：游客拦截、额度、入库并加入当前会话。"""

from __future__ import annotations

import asyncio
from typing import Protocol

from app.roles import GUEST_OWNER_PREFIX
from app.services.skills import (
    GitHubImportError,
    SkillImportError,
    SkillStoreError,
    install_from_github,
    list_selected,
    sync_selection,
)

INSTALL_SKILL = "install_github_skill"


class InstallScope(Protocol):
    owner_key: str
    conversation_id: str | None
    role: str
    skill_ids: frozenset[str]


INSTALL_SPEC = {
    "type": "function",
    "function": {
        "name": INSTALL_SKILL,
        "description": "从 GitHub 安装一个个人 Skill。仅接受公开 GitHub 仓库、tree 子目录或 SKILL.md 的 blob 地址。安装后自动加入当前会话，下一轮生效。游客不能安装。",
        "parameters": {
            "type": "object",
            "properties": {
                "url": {
                    "type": "string",
                    "description": "https://github.com/owner/repo 或 tree/blob URL",
                }
            },
            "required": ["url"],
        },
    },
}


async def run_install_github_skill(args: dict, scope: InstallScope | None):
    if scope is None or not scope.owner_key:
        return "缺少身份，无法安装 Skill。", "缺少身份", False, "skill_scope_missing", None
    if getattr(scope, "role", None) == "guest" or scope.owner_key.startswith(GUEST_OWNER_PREFIX):
        return (
            "游客不能安装 Skill，请先注册或登录成为正式用户后再试。",
            "游客不能安装 Skill",
            False,
            "guest_skill_install",
            None,
        )
    url = str(args.get("url") or "").strip()
    if not url:
        return "请提供 GitHub Skill 地址。", "缺少 URL", False, "skill_url_missing", None
    try:
        skill, subdir = await install_from_github(
            url,
            owner_key=scope.owner_key,
            role=getattr(scope, "role", "member"),
        )
    except (GitHubImportError, SkillImportError, SkillStoreError) as exc:
        code = getattr(exc, "code", None) or "skill_install_failed"
        return str(exc), "安装失败", False, code, None
    except Exception as exc:  # noqa: BLE001
        return f"Skill 安装失败：{exc}", "安装失败", False, "skill_install_failed", None

    added = False
    already = False
    if scope.conversation_id:
        try:
            current = await asyncio.to_thread(
                list_selected, scope.conversation_id, scope.owner_key
            )
            ids = [item.id for item in current]
            already = skill.id in ids
            if not already:
                ids.append(skill.id)
                await asyncio.to_thread(
                    sync_selection, scope.conversation_id, scope.owner_key, ids
                )
                added = True
        except Exception:  # noqa: BLE001
            added = False
    if not scope.conversation_id:
        suffix = "；请在 Skill 选择器中勾选"
    elif already:
        suffix = "，已在当前会话中"
    elif added:
        suffix = "，已加入当前会话，下一轮生效"
    else:
        suffix = "；请安装后在 Skill 选择器中勾选"
    return (
        f"已安装「{skill.name}」{suffix}。",
        "Skill 已安装",
        True,
        None,
        {"skill_id": skill.id, "name": skill.name, "subdir": subdir, "added": added},
    )
