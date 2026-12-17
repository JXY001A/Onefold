"""知识页发布、丢弃、归档、恢复与回滚状态机。"""

from __future__ import annotations

import json

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from ...knowledge_status import (
    CreatorType,
    PageStatus,
    VersionStatus,
)
from ...models import KnowledgePageVersion, ToolCall, now
from ..documents.knowledge_access import PUBLIC_OWNER_KEY
from . import preview, store
from .serializers import serialize_page, serialize_version
from .errors import KnowledgeConflict, KnowledgeError, KnowledgeNotFound
from .rag_sync import defer_published_page_sync, remove_page_shadows, sync_published_page


def _sync_draft_tool_status(db: Session, version_statuses: dict[str, str]) -> None:
    """把版本最新状态回写到工具审计 data_json，保证刷新/重开会话时草稿回执状态一致。"""
    version_ids = [vid for vid in version_statuses if vid]
    if not version_ids:
        return
    rows = db.execute(
        select(ToolCall).where(
            ToolCall.tool_name == "save_knowledge_page_draft",
            or_(*(ToolCall.data_json.contains(vid) for vid in version_ids)),
        )
    ).scalars().all()
    changed = False
    for row in rows:
        if not row.data_json:
            continue
        try:
            data = json.loads(row.data_json)
        except (TypeError, ValueError):
            continue
        if not isinstance(data, dict) or data.get("kind") != "knowledge_page_draft":
            continue
        status = version_statuses.get(str(data.get("version_id") or ""))
        if not status or data.get("version_status") == status:
            continue
        data["version_status"] = status
        row.data_json = json.dumps(data, ensure_ascii=False)
        changed = True
    if changed:
        db.commit()


def publish_version(
    db: Session,
    owner_key: str,
    page_id: str,
    version_id: str,
    *,
    confirmed_by: str | None = None,
    defer_index: bool = False,
) -> dict:
    page = store.get_page(db, owner_key, page_id)
    if page.owner_key == PUBLIC_OWNER_KEY:
        raise KnowledgeConflict("公共知识页为只读快照，请使用管理员公共发布流程")
    if page.status == PageStatus.ARCHIVED.value:
        raise KnowledgeConflict("已归档的知识页需要先恢复")
    version = store.get_version(db, owner_key, page_id, version_id)
    if version.status != VersionStatus.PENDING.value or page.pending_version_id != version.id:
        raise KnowledgeConflict("该版本不是当前待确认版本")
    result = preview.preflight(db, page, version)
    if result["conflict"]:
        raise KnowledgeConflict("页面已更新，请重新生成基于最新版本的内容后再确认")
    if result["errors"]:
        messages = "；".join(c["text"] for c in result["checks"] if c["level"] == "error")
        raise KnowledgeError(f"发布前检查未通过：{messages}")
    timestamp = now()
    superseded_id: str | None = None
    if page.current_published_version_id:
        old = db.get(KnowledgePageVersion, page.current_published_version_id)
        if old is not None and old.status == VersionStatus.PUBLISHED.value:
            old.status = VersionStatus.SUPERSEDED.value
            old.updated_at = timestamp
            superseded_id = old.id
    version.status = VersionStatus.PUBLISHED.value
    version.confirmed_by = confirmed_by
    version.confirmed_at = timestamp
    version.updated_at = timestamp
    page.current_published_version_id = version.id
    page.pending_version_id = None
    page.status = PageStatus.PUBLISHED.value
    page.published_at = page.published_at or timestamp
    page.archived_at = None
    page.updated_at = timestamp
    db.commit()
    draft_statuses = {version.id: VersionStatus.PUBLISHED.value}
    if superseded_id:
        draft_statuses[superseded_id] = VersionStatus.SUPERSEDED.value
    _sync_draft_tool_status(db, draft_statuses)
    if defer_index:
        sync = defer_published_page_sync(db, page)
    else:
        sync = sync_published_page(db, page)
    db.refresh(page)
    return {"page": serialize_page(db, page), "version": serialize_version(version), "sync_status": sync}


def discard_pending(db: Session, owner_key: str, page_id: str, version_id: str) -> dict:
    page = store.get_page(db, owner_key, page_id)
    version = store.get_version(db, owner_key, page_id, version_id)
    if version.status != VersionStatus.PENDING.value:
        raise KnowledgeConflict("只有待确认版本可以丢弃")
    timestamp = now()
    version.status = VersionStatus.DISCARDED.value
    version.updated_at = timestamp
    if page.pending_version_id == version.id:
        page.pending_version_id = None
    if not page.current_published_version_id and page.status == PageStatus.INBOX.value:
        page.status = PageStatus.DRAFT.value
    page.updated_at = timestamp
    db.commit()
    _sync_draft_tool_status(db, {version.id: VersionStatus.DISCARDED.value})
    return {"page": serialize_page(db, page), "version": serialize_version(version)}


def archive_page(db: Session, owner_key: str, page_id: str) -> dict:
    page = store.get_page(db, owner_key, page_id)
    if page.owner_key == PUBLIC_OWNER_KEY:
        raise KnowledgeConflict("公共知识页请使用管理员下架接口")
    if page.status == PageStatus.ARCHIVED.value:
        return serialize_page(db, page)
    timestamp = now()
    page.status = PageStatus.ARCHIVED.value
    page.archived_at = timestamp
    page.updated_at = timestamp
    db.commit()
    remove_page_shadows(db, page)
    db.commit()
    return serialize_page(db, page)


def restore_page(db: Session, owner_key: str, page_id: str) -> dict:
    page = store.get_page(db, owner_key, page_id)
    if page.owner_key == PUBLIC_OWNER_KEY:
        raise KnowledgeConflict("公共知识页已下架，请由管理员重新发布")
    if page.status != PageStatus.ARCHIVED.value:
        return serialize_page(db, page)
    page.status = (
        PageStatus.PUBLISHED.value if page.current_published_version_id else PageStatus.DRAFT.value
    )
    page.archived_at = None
    page.updated_at = now()
    db.commit()
    if page.current_published_version_id:
        sync_published_page(db, page)
    db.refresh(page)
    return serialize_page(db, page)


def rollback_page(
    db: Session,
    owner_key: str,
    page_id: str,
    version_id: str,
    *,
    change_summary: str = "",
    created_by_type: str = CreatorType.USER.value,
    source_conversation_id: str | None = None,
    source_run_id: str | None = None,
) -> KnowledgePageVersion:
    """基于历史版本创建新的待确认版本，不直接覆盖线上内容。"""
    page = store.get_page(db, owner_key, page_id)
    source = store.get_version(db, owner_key, page_id, version_id)
    if source.status not in {
        VersionStatus.PUBLISHED.value,
        VersionStatus.SUPERSEDED.value,
        VersionStatus.PENDING.value,
    }:
        raise KnowledgeConflict("该版本不可用于回滚")
    if source.id == page.current_published_version_id and source.status == VersionStatus.PUBLISHED.value:
        raise KnowledgeError("该版本已经是当前线上版本")
    version = store.create_pending_version(
        db,
        owner_key,
        page_id,
        content_type=source.content_type,
        markdown_content=source.markdown_content,
        bundle_id=source.bundle_id,
        html_entry_path=source.html_entry_path,
        change_summary=change_summary or f"回滚自历史版本 v{source.version_no}",
        created_by_type=created_by_type,
        source_conversation_id=source_conversation_id,
        source_run_id=source_run_id,
    )
    return version

