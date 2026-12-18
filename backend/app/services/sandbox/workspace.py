"""虚拟文件系统：/workspace 读写、/skills 只读，按会话与选中 Skill 限定。"""

from __future__ import annotations

import os
import re
import stat
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

from ...config import settings
from ...db import SessionLocal
from ...roles import GUEST_OWNER_PREFIX
from ..history import conversation_owned_by
from ..skills import get_visible_enabled
from . import path_safety
from .path_safety import PathSafetyError

ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
MAX_READ = 1024 * 1024
MAX_WRITE = 1024 * 1024
MAX_LINES = 5000


@dataclass(frozen=True)
class Resolved:
    root: Path
    parts: tuple[str, ...]
    read_only: bool
    display: str


def _data() -> Path:
    return settings.data_dir


def skill_dir(skill_id: str) -> Path:
    return _data() / "skills" / skill_id


def workspace_dir(conversation_id: str) -> Path:
    return _data() / "workspaces" / conversation_id


def _clean_id(value: str) -> str:
    if not ID_RE.fullmatch(value or ""):
        raise PathSafetyError("非法 ID")
    return value


def resolve(
    owner_key: str,
    conversation_id: str | None,
    selected_skill_ids: frozenset[str],
    virtual: str,
    *,
    write: bool = False,
) -> Resolved:
    raw = (virtual or "").strip()
    if not raw or not raw.startswith("/"):
        raise PathSafetyError("路径必须是 /workspace 或 /skills 下的虚拟路径")
    if "\x00" in raw or "\\" in raw or raw.startswith("//"):
        raise PathSafetyError("路径包含非法字符")
    parsed = PurePosixPath(raw.lstrip("/"))
    if ".." in parsed.parts:
        raise PathSafetyError("路径不允许跳出工作区")
    parts = parsed.parts
    if not parts:
        raise PathSafetyError("路径不完整")
    root_name = parts[0]
    rest = parts[1:]
    if root_name == "workspace":
        if owner_key.startswith(GUEST_OWNER_PREFIX):
            raise PathSafetyError("游客不能访问工作区")
        if not conversation_id or not conversation_owned_by(conversation_id, owner_key):
            raise PathSafetyError("会话不存在")
        root = workspace_dir(_clean_id(conversation_id))
        root.mkdir(parents=True, exist_ok=True)
        if root.is_symlink():
            raise PathSafetyError("工作区路径非法")
        return Resolved(root, tuple(rest), False, f"/workspace/{'/'.join(rest)}")
    if root_name == "skills" and rest:
        skill_id = _clean_id(rest[0])
        if skill_id not in selected_skill_ids:
            raise PathSafetyError("该 Skill 未在当前会话选中")
        with SessionLocal() as db:
            skill = get_visible_enabled(db, skill_id, owner_key)
            if skill is None:
                raise PathSafetyError("Skill 不存在或已停用")
            root = skill_dir(skill_id)
        if write:
            raise PathSafetyError("/skills 是只读目录")
        return Resolved(root, tuple(rest[1:]), True, f"/skills/{skill_id}/{ '/'.join(rest[1:]) }")
    raise PathSafetyError("只支持 /workspace 和 /skills")


def read_text(
    owner_key: str,
    conversation_id: str | None,
    selected_skill_ids: frozenset[str],
    virtual: str,
    *,
    offset: int = 1,
    limit: int = 2000,
) -> dict:
    resolved = resolve(owner_key, conversation_id, selected_skill_ids, virtual)
    if not resolved.parts:
        raise PathSafetyError("路径必须指向文件")
    data = path_safety.read_beneath(resolved.root, resolved.parts, MAX_READ)
    if b"\x00" in data[:8192]:
        raise PathSafetyError("二进制文件不能按文本读取")
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        text = data.decode("utf-8", "replace")
    lines = text.splitlines()
    total = len(lines)
    start = max(1, offset) - 1
    end = min(total, start + max(1, min(limit, MAX_LINES)))
    selected = lines[start:end]
    numbered = "\n".join(f"{start + idx + 1:>6}\t{line[:2000]}" for idx, line in enumerate(selected))
    return {
        "path": resolved.display,
        "content": numbered,
        "total_lines": total,
        "truncated": end < total,
    }


def read_bytes(
    owner_key: str,
    conversation_id: str | None,
    selected_skill_ids: frozenset[str],
    virtual: str,
    *,
    max_bytes: int = MAX_READ,
) -> dict:
    """安全读取虚拟文件系统里的二进制文件，逐级禁止 symlink 与路径逃逸。"""
    resolved = resolve(owner_key, conversation_id, selected_skill_ids, virtual)
    if not resolved.parts:
        raise PathSafetyError("路径必须指向文件")
    data = path_safety.read_beneath(resolved.root, resolved.parts, max_bytes)
    return {"path": resolved.display, "data": data, "size": len(data)}


def list_dir(
    owner_key: str,
    conversation_id: str | None,
    selected_skill_ids: frozenset[str],
    virtual: str,
) -> dict:
    # /skills 根目录：列出当前会话可用 Skill 的目录（用 skill_id 作为目录名）
    if (virtual or "").strip().rstrip("/") == "/skills":
        rows = []
        with SessionLocal() as db:
            for skill_id in sorted(selected_skill_ids):
                if get_visible_enabled(db, skill_id, owner_key) is None:
                    continue
                root = skill_dir(skill_id)
                if root.is_symlink() or not root.is_dir():
                    continue
                rows.append({"name": skill_id, "kind": "dir", "size": 0})
        return {"path": "/skills", "items": rows, "truncated": len(rows) >= 200}
    resolved = resolve(owner_key, conversation_id, selected_skill_ids, virtual)
    rows = path_safety.list_beneath(resolved.root, resolved.parts)
    return {"path": resolved.display, "items": rows, "truncated": len(rows) >= 200}


def write_text(
    owner_key: str,
    conversation_id: str | None,
    selected_skill_ids: frozenset[str],
    virtual: str,
    content: str,
) -> dict:
    if len(content.encode("utf-8")) > MAX_WRITE:
        raise PathSafetyError("写入内容超过 1 MB")
    resolved = resolve(
        owner_key,
        conversation_id,
        selected_skill_ids,
        virtual,
        write=True,
    )
    target = resolved.root.joinpath(*resolved.parts)
    created = not target.exists()
    size = path_safety.write_beneath(
        resolved.root, resolved.parts, content.encode("utf-8")
    )
    return {"path": resolved.display, "bytes": size, "created": created}


def write_bytes(
    owner_key: str,
    conversation_id: str | None,
    selected_skill_ids: frozenset[str],
    virtual: str,
    content: bytes,
) -> dict:
    """写入工作区二进制文件（如上传附件），绕过文本 1MB 限制但保持路径安全。"""
    resolved = resolve(
        owner_key,
        conversation_id,
        selected_skill_ids,
        virtual,
        write=True,
    )
    size = path_safety.write_beneath(resolved.root, resolved.parts, content)
    return {"path": resolved.display, "bytes": size}


def snapshot_files(
    owner_key: str,
    conversation_id: str | None,
    *,
    include_artifacts: bool = False,
) -> dict[str, tuple[int, int]]:
    """记录工作区文件快照（虚拟路径 → mtime_ns, size），用于检测代码生成文件。"""
    if not conversation_id:
        return {}
    try:
        resolved = resolve(owner_key, conversation_id, frozenset(), "/workspace")
    except PathSafetyError:
        return {}
    root = resolved.root
    if root.is_symlink() or not root.is_dir():
        return {}
    out: dict[str, tuple[int, int]] = {}
    for base, dirs, files in os.walk(root, topdown=True, followlinks=False):
        rel_base = "" if base == str(root) else os.path.relpath(base, root).replace(os.sep, "/")
        kept_dirs = []
        for name in dirs:
            if name == ".onefold":
                continue
            if not rel_base and name == "artifacts" and not include_artifacts:
                continue
            if os.path.islink(os.path.join(base, name)):
                continue
            kept_dirs.append(name)
        dirs[:] = kept_dirs
        for name in files:
            full = os.path.join(base, name)
            if os.path.islink(full):
                continue
            try:
                st = os.stat(full, follow_symlinks=False)
            except OSError:
                continue
            if not stat.S_ISREG(st.st_mode):
                continue
            rel = os.path.relpath(full, root).replace(os.sep, "/")
            out[f"/workspace/{rel}"] = (int(st.st_mtime_ns), int(st.st_size))
    return out


def cleanup_turn_scratch(owner_key: str, conversation_id: str | None) -> None:
    """每轮结束后清理纯运行期临时文件，保留 knowledge-pages / uploads / artifacts。"""
    if not owner_key or not conversation_id:
        return
    try:
        resolved = resolve(owner_key, conversation_id, frozenset(), "/workspace")
    except PathSafetyError:
        return
    onefold = resolved.root / ".onefold"
    if onefold.is_symlink() or not onefold.is_dir():
        return
    import shutil

    for name in ("runs", "output"):
        target = onefold / name
        if target.is_dir() and not target.is_symlink():
            shutil.rmtree(target, ignore_errors=True)
