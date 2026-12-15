"""Skill 包解析与安全落盘：单 SKILL.md 或 zip，拒绝路径逃逸与 symlink。"""

from __future__ import annotations

import hashlib
import re
import shutil
from pathlib import Path
from uuid import uuid4

import frontmatter

from ...config import settings
from .skill_archive import SkillImportError, extract_tar, extract_zip, safe_member

NAME_RE = re.compile(r"^[A-Za-z0-9_\-\u4e00-\u9fff]{2,64}$")
VERSION_RE = re.compile(r"^v?\d+\.\d+\.\d+$")
SUPPORTED_RUNTIME = {
    ".py": "python",
    ".sh": "bash",
    ".bash": "bash",
    ".js": "node",
    ".mjs": "node",
    ".cjs": "node",
}
KNOWN_UNSUPPORTED = {
    ".rb", ".go", ".java", ".php", ".rs", ".c", ".cpp", ".cs",
    ".pl", ".lua", ".ts", ".tsx",
}


def _skills_root() -> Path:
    root = settings.data_dir / "skills"
    root.mkdir(parents=True, exist_ok=True)
    return root


def _metadata(text: str) -> tuple[dict, str]:
    try:
        post = frontmatter.loads(text)
    except Exception as exc:  # noqa: BLE001 - yaml 错误要转成用户文案
        raise SkillImportError(f"frontmatter 解析失败：{exc}") from exc
    meta = dict(post.metadata or {})
    name = str(meta.get("name") or "").strip()
    description = str(meta.get("description") or "").strip()
    version = str(meta.get("version") or "").strip() or None
    summary = str(
        meta.get("short_description") or meta.get("summary") or meta.get("tagline") or ""
    ).strip()
    summary = " ".join(summary.split()) or None
    if not NAME_RE.fullmatch(name):
        raise SkillImportError("name 必须是 2~64 位字母、数字、下划线、短横线或中文")
    if not description:
        raise SkillImportError("frontmatter 缺少 description")
    if len(description) > settings.skills_description_chars:
        raise SkillImportError(f"description 不能超过 {settings.skills_description_chars} 字")
    if summary and len(summary) > 80:
        raise SkillImportError("short_description 不能超过 80 字")
    if version and not VERSION_RE.fullmatch(version):
        raise SkillImportError("version 必须形如 v1.2.0")
    return {
        "name": name,
        "description": description,
        "version": version,
        "summary": summary,
    }, post.content


def _script_info(root: Path) -> tuple[bool, list[str], int]:
    runtimes: set[str] = set()
    unsupported = 0
    for path in root.rglob("*"):
        if not path.is_file() or path.is_symlink():
            continue
        suffix = path.suffix.lower()
        runtime = SUPPORTED_RUNTIME.get(suffix)
        if runtime:
            runtimes.add(runtime)
            continue
        if suffix in KNOWN_UNSUPPORTED:
            unsupported += 1
            continue
        try:
            head = path.read_bytes()[:128].decode("utf-8", "ignore")
        except OSError:
            continue
        if not head.startswith("#!"):
            continue
        lowered = head.lower()
        if "python" in lowered:
            runtimes.add("python")
        elif "node" in lowered:
            runtimes.add("node")
        elif "bash" in lowered or "/sh" in lowered:
            runtimes.add("bash")
        else:
            unsupported += 1
    return bool(runtimes or unsupported), sorted(runtimes), unsupported


def _hash_package(root: Path) -> str:
    digest = hashlib.sha256()
    for path in sorted(root.rglob("*")):
        if path.is_file() and not path.is_symlink():
            digest.update(path.relative_to(root).as_posix().encode())
            digest.update(b"\0")
            digest.update(path.read_bytes())
            digest.update(b"\0")
    return digest.hexdigest()


def _finalize(temp: Path, skill_id: str) -> dict:
    md = temp / "SKILL.md"
    if not md.is_file() or md.is_symlink():
        raise SkillImportError("缺少 SKILL.md")
    try:
        text = md.read_text("utf-8")
    except UnicodeDecodeError as exc:
        raise SkillImportError("SKILL.md 必须是 UTF-8") from exc
    meta, _ = _metadata(text)
    has_script, runtimes, unsupported = _script_info(temp)
    content_hash = _hash_package(temp)
    size = sum(p.stat().st_size for p in temp.rglob("*") if p.is_file())
    final = _skills_root() / skill_id
    if final.exists():
        raise SkillImportError("Skill 目录已存在")
    temp.replace(final)
    return {
        **meta,
        "path": str(final),
        "has_script": has_script,
        "script_runtimes": runtimes,
        "unsupported_scripts": unsupported,
        "content_hash": content_hash,
        "size": size,
    }


def import_package(data: bytes, filename: str, skill_id: str) -> dict:
    """把上传内容落到 data/skills/<id>，返回可用于入库的元数据。"""
    if len(data) > settings.skills_import_max_mb * 1024 * 1024:
        raise SkillImportError(f"文件不能超过 {settings.skills_import_max_mb} MB")
    root = _skills_root()
    final = root / skill_id
    temp = root / f".tmp-{uuid4().hex}"
    if final.exists():
        raise SkillImportError("Skill 目录已存在")
    temp.mkdir(parents=True, exist_ok=False)
    try:
        suffix = Path(filename or "").suffix.lower()
        if suffix == ".zip":
            extract_zip(data, temp)
        elif suffix in (".md", ".markdown"):
            if len(data) > settings.skills_file_max_kb * 1024:
                raise SkillImportError(f"SKILL.md 不能超过 {settings.skills_file_max_kb} KB")
            (temp / "SKILL.md").write_bytes(data)
        else:
            raise SkillImportError("只支持 .md 或 .zip")
        return _finalize(temp, skill_id)
    except Exception:
        shutil.rmtree(temp, ignore_errors=True)
        shutil.rmtree(final, ignore_errors=True)
        raise


def import_tar_package(data: bytes, skill_id: str, subdir: str | None = None) -> dict:
    if len(data) > settings.skills_import_max_mb * 1024 * 1024:
        raise SkillImportError(f"文件不能超过 {settings.skills_import_max_mb} MB")
    root = _skills_root()
    final = root / skill_id
    temp = root / f".tmp-{uuid4().hex}"
    if final.exists():
        raise SkillImportError("Skill 目录已存在")
    temp.mkdir(parents=True, exist_ok=False)
    try:
        extract_tar(data, temp, subdir)
        return _finalize(temp, skill_id)
    except Exception:
        shutil.rmtree(temp, ignore_errors=True)
        shutil.rmtree(final, ignore_errors=True)
        raise
