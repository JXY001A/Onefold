"""Artifact 持久化：把 sandbox workspace 产物登记到 data/artifacts。"""

from __future__ import annotations

import hashlib
import mimetypes
import shutil
from datetime import datetime, timedelta, timezone
from pathlib import Path, PurePosixPath
from uuid import uuid4

from sqlalchemy import select

from ...config import settings
from ...db import SessionLocal
from ...models import Artifact, now
from ..files.refs import preview_kind
from ..skills.skill_archive import SkillImportError, safe_member

MAX_ARTIFACTS = 20
MAX_ARTIFACT_MB = 50


def artifact_root() -> Path:
    root = settings.data_dir / "artifacts"
    root.mkdir(parents=True, exist_ok=True)
    return root


def _mime(name: str, given: str | None) -> str:
    return given or mimetypes.guess_type(name)[0] or "application/octet-stream"


def _serialize(row: Artifact) -> dict:
    name = row.filename or Path(row.path).name
    mime = row.mime or "application/octet-stream"
    return {
        "id": row.id,
        "source": "artifact",
        "name": name,
        "mime": mime,
        "size": row.size,
        "preview_kind": preview_kind(name, mime),
        "preview_url": f"/api/artifacts/{row.id}?inline=1",
        "download_url": f"/api/artifacts/{row.id}",
        "capabilities": ["preview", "download"],
    }


def register_artifacts(
    *,
    owner_key: str,
    conversation_id: str | None,
    run_id: str | None,
    items: list[dict],
) -> list[dict]:
    """复制 runner 产物并入库；返回前端可用的文件描述。"""
    if not owner_key or not conversation_id or not items:
        return []
    workspace = (settings.data_dir / "workspaces" / conversation_id).resolve()
    out: list[dict] = []
    for raw in items[:MAX_ARTIFACTS]:
        rel_value = str(raw.get("path") or "")
        try:
            rel = safe_member(rel_value)
        except SkillImportError:
            continue
        source = (workspace / "artifacts" / Path(*rel.parts)).resolve()
        try:
            source.relative_to(workspace)
        except ValueError:
            continue
        if source.is_symlink() or not source.is_file():
            continue
        size = source.stat().st_size
        if size > MAX_ARTIFACT_MB * 1024 * 1024:
            continue
        data = source.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        filename = Path(*rel.parts).name
        with SessionLocal() as db:
            existing = db.scalar(
                select(Artifact).where(
                    Artifact.owner_key == owner_key,
                    Artifact.conversation_id == conversation_id,
                    Artifact.sha256 == digest,
                    Artifact.filename == filename,
                )
            )
            if existing is not None and Path(existing.path).is_file():
                out.append(_serialize(existing))
                continue
            art_id = str(uuid4())
            dest = artifact_root() / art_id / filename
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            row = Artifact(
                id=art_id,
                run_id=run_id,
                user_id=None,
                owner_key=owner_key,
                conversation_id=conversation_id,
                filename=filename,
                mime=_mime(filename, raw.get("mime")),
                sha256=digest,
                path=str(dest),
                size=size,
                kind="generated",
                expires_at=datetime.now(timezone.utc) + timedelta(days=30),
                created_at=now(),
            )
            db.add(row)
            db.commit()
            db.refresh(row)
            out.append(_serialize(row))
    return out


def get_owned(artifact_id: str, owner_key: str) -> tuple[Artifact, Path] | None:
    with SessionLocal() as db:
        row = db.scalar(
            select(Artifact).where(
                Artifact.id == artifact_id,
                Artifact.owner_key == owner_key,
            )
        )
        if row is None:
            return None
        path = Path(row.path)
        root = artifact_root().resolve()
        try:
            target = path.resolve()
            target.relative_to(root)
        except ValueError:
            return None
        if target.is_symlink() or not target.is_file():
            return None
        return row, target
