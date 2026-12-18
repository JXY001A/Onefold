"""周期性维护：过期会话附件与孤儿工作区清理（由附件 worker 小时级触发）。"""

from __future__ import annotations

import logging
import shutil
import time
from datetime import timedelta
from pathlib import Path

from sqlalchemy import select

from ..config import settings
from ..db import SessionLocal
from ..models import Attachment, Conversation, as_utc, now

logger = logging.getLogger("onefold.maintenance")


def _remove_under(root: Path, target: Path) -> None:
    try:
        resolved_root = root.resolve()
        resolved = target.resolve()
        resolved.relative_to(resolved_root)
    except (OSError, ValueError):
        return
    if resolved.is_dir():
        shutil.rmtree(resolved, ignore_errors=True)
    else:
        resolved.unlink(missing_ok=True)


def cleanup_expired_attachments(days: int | None = None, owner_key: str | None = None) -> int:
    """清理超过 TTL 且所属会话不再活跃的附件记录与原文件。"""
    ttl_days = settings.attachment_ttl_days if days is None else days
    cutoff = now() - timedelta(days=ttl_days)
    removed_paths: list[Path] = []
    removed = 0
    with SessionLocal() as db:
        conversations = {
            row.id: row
            for row in db.execute(select(Conversation)).scalars().all()
        }
        stmt = select(Attachment)
        if owner_key:
            stmt = stmt.where(Attachment.owner_key == owner_key)
        rows = db.execute(stmt).scalars().all()
        for row in rows:
            if as_utc(row.updated_at) > cutoff:
                continue
            conv = conversations.get(row.conversation_id) if row.conversation_id else None
            if conv is not None and as_utc(conv.updated_at) > cutoff:
                continue
            removed_paths.append(Path(row.path).parent)
            db.delete(row)
            removed += 1
        if removed:
            db.commit()
    root = settings.data_dir / "attachments"
    for parent in removed_paths:
        _remove_under(root, parent)
    return removed


def _latest_mtime(path: Path) -> float:
    latest = path.stat().st_mtime
    for item in path.rglob("*"):
        try:
            latest = max(latest, item.lstat().st_mtime)
        except OSError:
            continue
    return latest


def cleanup_orphan_workspaces(grace_hours: int | None = None) -> int:
    """清理数据库里已经没有对应会话的工作区目录，避免异常退出留下永久垃圾。"""
    root = settings.data_dir / "workspaces"
    if not root.is_dir():
        return 0
    grace_s = (settings.workspace_orphan_grace_hours if grace_hours is None else grace_hours) * 3600
    cutoff = time.time() - grace_s
    with SessionLocal() as db:
        valid = set(db.execute(select(Conversation.id)).scalars().all())
    removed = 0
    for child in root.iterdir():
        if not child.is_dir() or child.is_symlink() or child.name in valid:
            continue
        try:
            if _latest_mtime(child) > cutoff:
                continue
        except OSError:
            continue
        shutil.rmtree(child, ignore_errors=True)
        removed += 1
    return removed


def run_periodic_cleanup() -> dict[str, int]:
    result = {
        "attachments": cleanup_expired_attachments(),
        "orphan_workspaces": cleanup_orphan_workspaces(),
    }
    if result["attachments"] or result["orphan_workspaces"]:
        logger.info(
            "periodic cleanup: attachments=%s orphan_workspaces=%s",
            result["attachments"],
            result["orphan_workspaces"],
        )
    return result
