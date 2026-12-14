"""GitHub Skill 安装：URL 解析、codeload 下载、SKILL.md 定位与入库。"""

from __future__ import annotations

import asyncio
import io
import tarfile
import time
from pathlib import Path, PurePosixPath
from urllib.parse import quote, urljoin, urlparse
from uuid import uuid4

import httpx

from ...config import settings
from ...roles import is_admin
from .skill_archive import safe_member
from .skill_import import SkillImportError, import_tar_package
from .skill_install import count_personal, create_imported_locked
from .skill_store import SkillStoreError

ALLOWED_HOSTS = {"github.com", "www.github.com", "codeload.github.com"}
_branch_cache: dict[tuple[str, str], tuple[str, float]] = {}


class GitHubImportError(ValueError):
    pass


def parse_github_url(url: str) -> dict:
    parsed = urlparse((url or "").strip())
    if parsed.scheme != "https" or parsed.hostname not in {"github.com", "www.github.com"}:
        raise GitHubImportError("只支持 https://github.com/... 地址")
    if parsed.username or parsed.password or parsed.port or parsed.query or parsed.fragment:
        raise GitHubImportError("GitHub 地址不能带账号、端口、query 或 fragment")
    parts = [p for p in parsed.path.split("/") if p]
    if len(parts) < 2:
        raise GitHubImportError("GitHub 地址必须包含 owner/repo")
    owner, repo = parts[0], parts[1].removesuffix(".git")
    for value in (owner, repo):
        if not value or any(ch in value for ch in ("\\", " ", "\x00")):
            raise GitHubImportError("GitHub 仓库名非法")
    ref = None
    subdir = None
    if len(parts) >= 4 and parts[2] in ("tree", "blob"):
        ref = parts[3]
        rest = parts[4:]
        if parts[2] == "blob":
            if not rest or rest[-1] != "SKILL.md":
                raise GitHubImportError("blob 地址必须指向 SKILL.md")
            subdir = "/".join(rest[:-1])
        else:
            subdir = "/".join(rest)
        if subdir:
            safe = safe_member(subdir)
            subdir = safe.as_posix()
    return {"owner": owner, "repo": repo, "ref": ref, "subdir": subdir}


async def _default_branch(owner: str, repo: str) -> str:
    key = (owner, repo)
    cached = _branch_cache.get(key)
    if cached and cached[1] > time.monotonic():
        return cached[0]
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "Onefold/1.0"}
    if settings.github_token:
        headers["Authorization"] = f"Bearer {settings.github_token}"
    try:
        async with httpx.AsyncClient(timeout=settings.github_api_timeout_s) as client:
            res = await client.get(f"https://api.github.com/repos/{owner}/{repo}", headers=headers)
        if res.status_code >= 400:
            raise GitHubImportError("无法读取 GitHub 仓库")
        branch = str(res.json().get("default_branch") or "main")
    except Exception:
        branch = "main"
    _branch_cache[key] = (branch, time.monotonic() + 600)
    return branch


def _allowed(url: str) -> bool:
    host = urlparse(url).hostname or ""
    return host in ALLOWED_HOSTS


async def _download(url: str) -> bytes:
    limit = settings.skills_import_max_mb * 1024 * 1024
    current = url
    async with httpx.AsyncClient(
        timeout=settings.github_download_timeout_s,
        follow_redirects=False,
    ) as client:
        for _ in range(4):
            if not _allowed(current):
                raise GitHubImportError("GitHub 下载跳转到了非白名单域名")
            async with client.stream(
                "GET", current, headers={"User-Agent": "Onefold/1.0"}
            ) as res:
                if res.status_code in (301, 302, 303, 307, 308):
                    target = res.headers.get("location")
                    if not target:
                        raise GitHubImportError("GitHub 下载重定向缺少地址")
                    current = urljoin(current, target)
                    continue
                if res.status_code == 404:
                    raise FileNotFoundError(current)
                if res.status_code >= 400:
                    raise GitHubImportError(f"GitHub 下载失败（HTTP {res.status_code}）")
                length = res.headers.get("content-length")
                if length and int(length) > limit:
                    raise GitHubImportError("GitHub 仓库压缩包超过大小限制")
                chunks = []
                total = 0
                async for chunk in res.aiter_bytes():
                    total += len(chunk)
                    if total > limit:
                        raise GitHubImportError("GitHub 仓库压缩包超过大小限制")
                    chunks.append(chunk)
                return b"".join(chunks)
    raise GitHubImportError("GitHub 下载重定向次数过多")


async def download_repo(owner: str, repo: str, ref: str | None) -> bytes:
    refs = [ref] if ref else [await _default_branch(owner, repo), "main", "master"]
    last: Exception | None = None
    for item in dict.fromkeys(refs):
        url = f"https://codeload.github.com/{owner}/{repo}/tar.gz/{quote(item, safe='')}"
        try:
            return await _download(url)
        except FileNotFoundError as exc:
            last = exc
            continue
    raise GitHubImportError("GitHub 仓库或分支不存在") from last


def find_skill_dir(data: bytes, subdir: str | None) -> str:
    try:
        archive = tarfile.open(fileobj=io.BytesIO(data), mode="r:gz")
    except tarfile.TarError as exc:
        raise GitHubImportError("GitHub 返回的不是有效 tar.gz") from exc
    candidates: set[str] = set()
    with archive:
        for member in archive.getmembers():
            name = member.name.replace("\\", "/").lstrip("./")
            if not name.endswith("SKILL.md") or not member.isfile():
                continue
            parts = PurePosixPath(name).parts
            if len(parts) < 2:
                continue
            rel = "/".join(parts[1:-1])
            candidates.add(rel)
    if subdir is not None:
        subdir = subdir.strip("/")
        if subdir not in candidates:
            raise GitHubImportError("指定目录下没有 SKILL.md")
        return subdir
    if not candidates:
        raise GitHubImportError("仓库里没有 SKILL.md")
    if "" in candidates:
        return ""
    ordered = sorted(candidates, key=lambda value: (len(PurePosixPath(value).parts), value))
    shallowest = [value for value in ordered if len(PurePosixPath(value).parts) == len(PurePosixPath(ordered[0]).parts)]
    if len(shallowest) > 1:
        raise GitHubImportError("仓库里有多个 Skill 目录，请使用 tree 子目录地址：" + "、".join(shallowest[:8]))
    return shallowest[0]


async def install_from_github(
    url: str, *, owner_key: str, role: str, visibility: str = "personal"
) -> tuple:
    if owner_key.startswith("guest:"):
        raise SkillStoreError("游客不能安装 Skill，请注册或登录成为正式用户后再试", 403, "guest_skill_install")
    if visibility not in ("personal", "public"):
        raise GitHubImportError("visibility 只能是 personal/public")
    if visibility == "public" and not is_admin(role):
        raise SkillStoreError("只有管理员可以发布公共 Skill", 403, "skill_public_denied")
    target = parse_github_url(url)
    if not is_admin(role) and count_personal(owner_key) >= settings.skills_personal_max:
        raise SkillStoreError(
            f"个人 Skill 已达 {settings.skills_personal_max} 个上限，请先删除不用的 Skill",
            403,
            "skill_personal_limit",
        )
    data = await download_repo(target["owner"], target["repo"], target["ref"])
    subdir = find_skill_dir(data, target["subdir"])
    skill_id = str(uuid4())
    try:
        package = await asyncio.to_thread(import_tar_package, data, skill_id, subdir)
        skill = await asyncio.to_thread(
            create_imported_locked,
            skill_id,
            package,
            visibility=visibility,
            owner_key=owner_key,
            role=role,
        )
        return skill, subdir
    except Exception:
        import shutil
        shutil.rmtree(settings.data_dir / "skills" / skill_id, ignore_errors=True)
        raise
