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
        "description": "从 GitHub 安装一个个人 Skill。仅接受公开 GitHub 仓库、tree 子目录或 SKILL.md 的 blob 地址。安装后自动加入当前会话，可立即读取 SKILL.md 使用；下一轮起自动进入 Skill 目录。游客不能安装。",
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
    path = f"/skills/{skill.id}/SKILL.md"
    if not scope.conversation_id:
        suffix = f"；请在 Skill 选择器中勾选，文件：{path}"
    elif already:
        suffix = f"，已在当前会话中，可直接读取；文件：{path}"
    elif added:
        suffix = f"，已加入当前会话，可直接读取；下一轮起自动进入 Skill 目录，文件：{path}"
    else:
        suffix = f"；请安装后在 Skill 选择器中勾选，文件：{path}"
    if added or already:
        # 当前轮继续执行后续工具时同步放开文件/脚本权限，避免下一工具误报未选中
        try:
            ids = set(getattr(scope, "skill_ids", ()) or ())
            ids.add(skill.id)
            setattr(scope, "skill_ids", frozenset(ids))
        except Exception:  # noqa: BLE001 - 作用域实现不兼容时由下一轮生效兜底
            pass
    return (
        f"已安装「{skill.name}」{suffix}。",
        "Skill 已安装",
        True,
        None,
        {"skill_id": skill.id, "name": skill.name, "subdir": subdir, "added": added, "path": path},
    )
