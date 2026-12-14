"""Skill 压缩包解包：zip/tar 路径与大小安全校验。"""

from __future__ import annotations

import io
import shutil
import stat
import tarfile
import zipfile
from pathlib import Path, PurePosixPath

from ...config import settings


class SkillImportError(ValueError):
    """导入失败；消息可直接展示给用户。"""


def safe_member(name: str) -> PurePosixPath:
    value = (name or "").replace("\\", "/")
    if not value or "\x00" in value:
        raise SkillImportError("压缩包包含非法文件名")
    path = PurePosixPath(value)
    if path.is_absolute() or ".." in path.parts or any(part in ("", ".") for part in path.parts):
        raise SkillImportError("压缩包包含非法路径")
    return path


def extract_zip(data: bytes, dest: Path) -> None:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile as exc:
        raise SkillImportError("不是有效的 zip 文件") from exc
    with archive:
        infos = [info for info in archive.infolist() if not info.is_dir()]
        if len(infos) > settings.skills_zip_files_max:
            raise SkillImportError(f"zip 文件不能超过 {settings.skills_zip_files_max} 个")
        total = 0
        for info in infos:
            member = safe_member(info.filename)
            mode = (info.external_attr >> 16) & 0o170000
            if stat.S_ISLNK(mode):
                raise SkillImportError("zip 不允许包含符号链接")
            total += info.file_size
            if total > settings.skills_import_max_mb * 1024 * 1024:
                raise SkillImportError(f"zip 解压后不能超过 {settings.skills_import_max_mb} MB")
            target = dest.joinpath(*member.parts)
            target.parent.mkdir(parents=True, exist_ok=True)
            with archive.open(info) as source, target.open("wb") as sink:
                shutil.copyfileobj(source, sink, length=64 * 1024)
        if not (dest / "SKILL.md").is_file():
            raise SkillImportError("zip 根目录必须包含 SKILL.md")


def extract_tar(data: bytes, dest: Path, subdir: str | None) -> None:
    try:
        archive = tarfile.open(fileobj=io.BytesIO(data), mode="r:gz")
    except tarfile.TarError as exc:
        raise SkillImportError("不是有效的 tar.gz 文件") from exc
    prefix = None
    total = 0
    count = 0
    sub = PurePosixPath(subdir.strip("/")) if subdir else None
    with archive:
        for member in archive:
            name = member.name.replace("\\", "/").lstrip("./")
            if not name:
                continue
            if prefix is None:
                prefix = name.split("/", 1)[0]
            if member.issym() or member.islnk() or member.ischr() or member.isblk() or member.isfifo():
                raise SkillImportError("tar 不允许包含链接或设备文件")
            if not (member.isfile() or member.isdir()):
                continue
            if not name.startswith(prefix + "/") and name != prefix:
                continue
            rel = name[len(prefix):].lstrip("/")
            if sub is not None:
                if rel != sub.as_posix() and not rel.startswith(sub.as_posix() + "/"):
                    continue
                rel = rel[len(sub.as_posix()):].lstrip("/")
            if not rel:
                continue
            target_rel = safe_member(rel)
            target = dest.joinpath(*target_rel.parts)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            count += 1
            if count > settings.skills_zip_files_max:
                raise SkillImportError(f"tar 文件不能超过 {settings.skills_zip_files_max} 个")
            total += member.size
            if total > settings.skills_import_max_mb * 1024 * 1024:
                raise SkillImportError(f"tar 解压后不能超过 {settings.skills_import_max_mb} MB")
            source = archive.extractfile(member)
            if source is None:
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with source, target.open("wb") as sink:
                shutil.copyfileobj(source, sink, length=64 * 1024)
    if not (dest / "SKILL.md").is_file():
        raise SkillImportError("Skill 目录必须包含 SKILL.md")
