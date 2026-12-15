"""runner 侧的宿主路径、Skill 挂载与工作区清理。"""

from __future__ import annotations

import hashlib
import mimetypes
import re
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path, PurePosixPath

from app.config import settings
from app.services.sandbox import path_safety

ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,80}$")
SCRIPT_META = {
    ".py": ("sandbox_python_image", ["python", "-I", "-B"]),
    ".sh": ("sandbox_python_image", ["bash"]),
    ".js": ("sandbox_python_image", ["node"]),
    ".mjs": ("sandbox_python_image", ["node"]),
    ".cjs": ("sandbox_python_image", ["node"]),
}


class PathError(ValueError):
    pass


def host_data() -> Path:
    raw = settings.sandbox_host_data_dir
    if not raw:
        if settings.data_dir.resolve() == Path("/data"):
            raise PathError("SANDBOX_HOST_DATA_DIR 未配置")
        raw = str(settings.data_dir.resolve())
    return Path(raw)


def workspace_size(path: Path) -> int:
    total = 0
    for item in path.rglob("*"):
        if item.is_file() and not item.is_symlink():
            total += item.stat().st_size
    return total


def cleanup_workspaces(days: int | None = None) -> int:
    root = host_data() / "workspaces"
    if not root.is_dir():
        return 0
    cutoff = datetime.now(timezone.utc) - timedelta(days=days or settings.sandbox_workspace_ttl_days)
    removed = 0
    for child in root.iterdir():
        if not child.is_dir() or child.is_symlink():
            continue
        mtime = datetime.fromtimestamp(child.stat().st_mtime, timezone.utc)
        if mtime < cutoff:
            shutil.rmtree(child, ignore_errors=True)
            removed += 1
    return removed


def skill_mounts(skill_ids: list[str]) -> dict[str, dict]:
    mounts: dict[str, dict] = {}
    for skill_id in skill_ids:
        if not ID_RE.fullmatch(skill_id or ""):
            raise PathError("非法 skill_id")
        host = host_data() / "skills" / skill_id
        if host.is_symlink() or not host.is_dir():
            raise PathError("Skill 目录不存在或非法")
        mounts[str(host)] = {"bind": f"/skills/{skill_id}", "mode": "ro"}
    return mounts


def script_path(skill_id: str, script: str) -> tuple[str, str]:
    if not ID_RE.fullmatch(skill_id or ""):
        raise PathError("非法 skill_id")
    rel = PurePosixPath((script or "").replace("\\", "/"))
    if rel.is_absolute() or ".." in rel.parts or not rel.parts:
        raise PathError("脚本路径非法")
    suffix = rel.suffix.lower()
    if suffix not in SCRIPT_META:
        raise PathError("当前沙箱不支持该脚本运行时")
    return f"/skills/{skill_id}/{rel.as_posix()}", suffix


def collect_artifacts(workspace: Path) -> list[dict]:
    root = workspace / "artifacts"
    if not root.is_dir() or root.is_symlink():
        return []
    out: list[dict] = []
    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.is_symlink():
            continue
        rel = path.relative_to(root).as_posix()
        if len(out) >= 20:
            break
        size = path.stat().st_size
        if size > 50 * 1024 * 1024:
            continue
        data = path.read_bytes()
        out.append({
            "path": rel,
            "size": size,
            "mime": mimetypes.guess_type(path.name)[0] or "application/octet-stream",
            "sha256": hashlib.sha256(data).hexdigest(),
        })
    return out


def prepare_code_file(workspace: Path, name: str, code: str) -> str:
    path_safety.write_beneath(workspace, (".onefold", "runs", name), code.encode("utf-8"))
    return f"/workspace/.onefold/runs/{name}"
