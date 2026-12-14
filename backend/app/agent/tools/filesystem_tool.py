"""通用文件工具：读写只发生在 /workspace 与当前选中的 /skills。"""

from __future__ import annotations

import asyncio
from typing import Protocol

from app.services.files.refs import build_file_ref
from app.services.sandbox import workspace
from app.services.sandbox.path_safety import PathSafetyError
from app.roles import GUEST_OWNER_PREFIX

READ_FILE = "read_file"
LIST_FILES = "list_files"
WRITE_FILE = "write_file"


class FileScope(Protocol):
    owner_key: str
    conversation_id: str | None
    skill_ids: frozenset[str]


READ_SPEC = {
    "type": "function",
    "function": {
        "name": READ_FILE,
        "description": "读取 /workspace 或当前会话已选 /skills 下的文本文件；返回行号和截断信息。",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "虚拟路径，如 /workspace/a.txt 或 /skills/<id>/SKILL.md"},
                "offset": {"type": "integer", "description": "起始行，1 起"},
                "limit": {"type": "integer", "description": "最多读取行数，默认 2000"},
            },
            "required": ["path"],
        },
    },
}

LIST_SPEC = {
    "type": "function",
    "function": {
        "name": LIST_FILES,
        "description": "列出 /workspace 或当前会话已选 /skills 下的目录内容。",
        "parameters": {
            "type": "object",
            "properties": {"path": {"type": "string", "description": "虚拟目录路径"}},
            "required": ["path"],
        },
    },
}

WRITE_SPEC = {
    "type": "function",
    "function": {
        "name": WRITE_FILE,
        "description": "写入 /workspace 下的文本文件；不能写 /skills、宿主路径或其他会话。",
        "parameters": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "虚拟路径，必须以 /workspace/ 开头"},
                "content": {"type": "string", "description": "UTF-8 文本，最大 1MB"},
            },
            "required": ["path", "content"],
        },
    },
}


def _clean_scope(scope: FileScope | None) -> FileScope | None:
    return scope if scope and scope.owner_key else None


def _error(exc: Exception) -> tuple[str, str, bool, str | None, None]:
    message = str(exc) or type(exc).__name__
    return f"文件操作失败：{message}", message, False, message, None


def _int(value: object, default: int) -> int:
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


async def run_read_file(args: dict, scope: FileScope | None):
    scope = _clean_scope(scope)
    if scope is None:
        return "缺少身份，无法读取文件。", "缺少身份", False, "file_scope_missing", None
    try:
        result = await asyncio.to_thread(
            workspace.read_text,
            scope.owner_key,
            scope.conversation_id,
            scope.skill_ids,
            str(args.get("path") or ""),
            offset=max(1, _int(args.get("offset"), 1)),
            limit=max(1, min(_int(args.get("limit"), 2000), 5000)),
        )
    except (PathSafetyError, OSError) as exc:
        return _error(exc)
    header = f"[{result['path']} · {result['total_lines']} 行"
    if result["truncated"]:
        header += " · 已截断"
    header += "]"
    return (
        header + "\n" + result["content"],
        f"读取 {result['path']}",
        True,
        None,
        result,
    )


async def run_list_files(args: dict, scope: FileScope | None):
    scope = _clean_scope(scope)
    if scope is None:
        return "缺少身份，无法列目录。", "缺少身份", False, "file_scope_missing", None
    try:
        result = await asyncio.to_thread(
            workspace.list_dir,
            scope.owner_key,
            scope.conversation_id,
            scope.skill_ids,
            str(args.get("path") or ""),
        )
    except (PathSafetyError, OSError) as exc:
        return _error(exc)
    lines = [
        f"- {row['name']}/" if row["kind"] == "dir" else f"- {row['name']} ({row['size']} bytes)"
        for row in result["items"]
    ]
    text = f"[{result['path']}]\n" + ("\n".join(lines) if lines else "（空目录）")
    return text, f"列出 {len(lines)} 项", True, None, result


async def run_write_file(args: dict, scope: FileScope | None):
    scope = _clean_scope(scope)
    if scope is None:
        return "缺少身份，无法写文件。", "缺少身份", False, "file_scope_missing", None
    if scope.owner_key.startswith(GUEST_OWNER_PREFIX):
        return "游客不能写文件。", "游客无写权限", False, "guest_write_denied", None
    try:
        result = await asyncio.to_thread(
            workspace.write_text,
            scope.owner_key,
            scope.conversation_id,
            scope.skill_ids,
            str(args.get("path") or ""),
            str(args.get("content") or ""),
        )
    except (PathSafetyError, OSError) as exc:
        return _error(exc)
    if scope.conversation_id:
        result["files"] = [
            build_file_ref(
                scope.conversation_id,
                str(result["path"]),
                int(result["bytes"]),
                op="created" if result.get("created") else "modified",
                tool_name=WRITE_FILE,
            )
        ]
    return (
        f"已写入 {result['path']}（{result['bytes']} bytes）",
        f"写入 {result['path']}",
        True,
        None,
        result,
    )
