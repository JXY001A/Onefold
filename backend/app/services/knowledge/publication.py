"""公共知识页发布：管理员把个人页当前已发布版本复制为只读公共快照。

公共副本使用保留归属 owner_key='public'，普通用户不可创建/修改/删除；
个人页与公共副本通过 source_page_id/source_version_id 关联，各自维护版本与索引。
"""

from __future__ import annotations

from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ...knowledge_status import (
    CreatorType,
    PageFormat,
    PageStatus,
    VersionStatus,
    Visibility,
)
from ...models import (
    AuditLog,
    KnowledgeCategory,
    KnowledgePage,
    KnowledgePageVersion,
    now,
)
from ..documents.knowledge_access import PUBLIC_OWNER_KEY
from .errors import KnowledgeConflict, KnowledgeError, KnowledgeNotFound
from .rag_sync import defer_published_page_sync, remove_page_shadows
from .serializers import page_tag_names, serialize_page, serialize_version, set_page_tags

_UNSET = object()


def _audit(
    db: Session,
    admin_id: str,
    action: str,
    target: str,
    detail: dict,
) -> None:
    db.add(
        AuditLog(
            id=str(uuid4()),
            user_id=admin_id,
            action=action,
            target=target,
            detail_json=detail,
        )
    )


def _copy_tags(db: Session, source_page: KnowledgePage, public_page: KnowledgePage) -> None:
    names = page_tag_names(db, source_page.id)
    set_page_tags(db, public_page.id, PUBLIC_OWNER_KEY, names, source="admin")


def _validate_public_category(db: Session, category_id: str | None) -> str | None:
    if not category_id:
        return None
    cat = db.get(KnowledgeCategory, category_id)
    if cat is None or cat.owner_key != PUBLIC_OWNER_KEY or cat.status != "active":
        raise KnowledgeError("公共分类不存在或已归档")
    return cat.id


def _latest_public_copy(db: Session, source_page_id: str) -> KnowledgePage | None:
    """返回来源页最近的公共副本（含已下架，便于重新发布复用同一页面 ID）。"""
    return db.execute(
        select(KnowledgePage)
        .where(
            KnowledgePage.owner_key == PUBLIC_OWNER_KEY,
            KnowledgePage.source_page_id == source_page_id,
        )
        .order_by(KnowledgePage.created_at.desc())
        .limit(1)
    ).scalars().first()


def publish_public_page(
    db: Session,
    admin_id: str,
    source_page_id: str,
    *,
    version_id: str | None = None,
) -> dict:
    """首次发布或更新公共副本；只允许发布来源页当前已发布版本。"""
    source = db.get(KnowledgePage, source_page_id)
    if source is None:
        raise KnowledgeNotFound("来源知识页不存在")
    if source.owner_key == PUBLIC_OWNER_KEY:
        raise KnowledgeConflict("该页面已经是公共知识页")
    if source.status != PageStatus.PUBLISHED.value or not source.current_published_version_id:
        raise KnowledgeConflict("只能发布已发布状态的知识页")
    if version_id and version_id != source.current_published_version_id:
        raise KnowledgeConflict("只能发布页面当前的已发布版本")
    source_version = db.get(KnowledgePageVersion, source.current_published_version_id)
    if (
        source_version is None
        or source_version.page_id != source.id
        or source_version.status != VersionStatus.PUBLISHED.value
    ):
        raise KnowledgeConflict("来源页面没有有效的已发布版本")
    if source_version.content_type == PageFormat.MARKDOWN.value and not (
        source_version.markdown_content or ""
    ).strip():
        raise KnowledgeError("无法发布空的 Markdown 内容")
    if source_version.content_type == PageFormat.HTML.value and (
        not source_version.bundle_id or not source_version.html_entry_path
    ):
        raise KnowledgeError("无法发布缺少资源包的 HTML 页面")

    timestamp = now()
    public_page = _latest_public_copy(db, source.id)
    updated = False
    if public_page is None:
        public_page = KnowledgePage(
            id=str(uuid4()),
            owner_key=PUBLIC_OWNER_KEY,
            title=source.title,
            summary=source.summary,
            format=source.format,
            category_id=None,
            status=PageStatus.PUBLISHED.value,
            visibility=Visibility.PUBLIC.value,
            current_published_version_id=None,
            pending_version_id=None,
            source_page_id=source.id,
            source_version_id=source_version.id,
            published_by=admin_id,
            created_at=timestamp,
            updated_at=timestamp,
            published_at=timestamp,
        )
        db.add(public_page)
        db.flush()
        version_no = 1
        base_version_id = None
        change_summary = f"发布自个人知识页《{source.title}》v{source_version.version_no}"
        action = "publish_public_knowledge_page"
        updated = True
    elif (
        public_page.current_published_version_id
        and public_page.source_version_id == source_version.id
        and public_page.status == PageStatus.PUBLISHED.value
    ):
        # 重复点击发布且版本未变化时保持幂等，不生成多余版本
        existing_version = db.get(KnowledgePageVersion, public_page.current_published_version_id)
        existing_info = serialize_page(db, public_page)
        return {
            "page": existing_info,
            "version": serialize_version(existing_version) if existing_version else None,
            "sync_status": existing_info["index_status"] or "pending",
            "updated": False,
        }
    else:
        old_version = (
            db.get(KnowledgePageVersion, public_page.current_published_version_id)
            if public_page.current_published_version_id
            else None
        )
        if old_version is not None and old_version.status == VersionStatus.PUBLISHED.value:
            old_version.status = VersionStatus.SUPERSEDED.value
            old_version.updated_at = timestamp
        version_no = (
            db.execute(
                select(func.max(KnowledgePageVersion.version_no)).where(
                    KnowledgePageVersion.page_id == public_page.id
                )
            ).scalar_one()
            or 0
        ) + 1
        base_version_id = public_page.current_published_version_id
        public_page.title = source.title
        public_page.summary = source.summary
        public_page.format = source.format
        public_page.source_version_id = source_version.id
        public_page.published_by = admin_id
        public_page.status = PageStatus.PUBLISHED.value
        public_page.visibility = Visibility.PUBLIC.value
        public_page.archived_at = None
        public_page.updated_at = timestamp
        public_page.published_at = public_page.published_at or timestamp
        change_summary = f"更新自个人知识页《{source.title}》v{source_version.version_no}"
        action = "update_public_knowledge_page"
        updated = True

    version_id_new = str(uuid4())
    public_version = KnowledgePageVersion(
        id=version_id_new,
        page_id=public_page.id,
        version_no=version_no,
        base_version_id=base_version_id,
        status=VersionStatus.PUBLISHED.value,
        content_type=source_version.content_type,
        markdown_content=source_version.markdown_content,
        bundle_id=source_version.bundle_id,
        html_entry_path=source_version.html_entry_path,
        meta_snapshot={
            "title": source.title,
            "summary": source.summary,
            "format": source.format,
            "visibility": Visibility.PUBLIC.value,
            "source_page_id": source.id,
            "source_version_id": source_version.id,
        },
        change_summary=change_summary,
        created_by_type=CreatorType.ADMIN.value,
        source_conversation_id=source_version.source_conversation_id,
        source_run_id=source_version.source_run_id,
        source_message_id=source_version.source_message_id,
        source_import_id=source_version.source_import_id,
        confirmed_by=admin_id,
        confirmed_at=timestamp,
        created_at=timestamp,
        updated_at=timestamp,
    )
    db.add(public_version)
    public_page.current_published_version_id = public_version.id
    public_page.pending_version_id = None
    _copy_tags(db, source, public_page)
    _audit(
        db,
        admin_id,
        action,
        public_page.id,
        {
            "source_page_id": source.id,
            "source_version_id": source_version.id,
            "public_page_id": public_page.id,
            "public_version_id": public_version.id,
            "public_version_no": version_no,
        },
    )
    db.commit()
    db.refresh(public_page)

    sync_status = defer_published_page_sync(db, public_page)
    db.refresh(public_page)
    return {
        "page": serialize_page(db, public_page),
        "version": serialize_version(public_version),
        "sync_status": sync_status,
        "updated": updated,
    }


def unpublish_public_page(db: Session, admin_id: str, public_page_id: str) -> dict:
    page = db.get(KnowledgePage, public_page_id)
    if page is None or page.owner_key != PUBLIC_OWNER_KEY:
        raise KnowledgeNotFound("公共知识页不存在")
    if page.status == PageStatus.ARCHIVED.value:
        return serialize_page(db, page)
    timestamp = now()
    page.status = PageStatus.ARCHIVED.value
    page.archived_at = timestamp
    page.updated_at = timestamp
    remove_page_shadows(db, page)
    _audit(
        db,
        admin_id,
        "unpublish_public_knowledge_page",
        page.id,
        {
            "source_page_id": page.source_page_id,
            "public_page_id": page.id,
        },
    )
    db.commit()
    db.refresh(page)
    return serialize_page(db, page)


def sync_public_page_from_source(db: Session, admin_id: str, public_page_id: str) -> dict:
    page = db.get(KnowledgePage, public_page_id)
    if page is None or page.owner_key != PUBLIC_OWNER_KEY:
        raise KnowledgeNotFound("公共知识页不存在")
    if page.status == PageStatus.ARCHIVED.value:
        raise KnowledgeConflict("公共知识页已下架，请从个人页重新发布")
    if not page.source_page_id:
        raise KnowledgeConflict("公共知识页缺少来源页面信息")
    return publish_public_page(db, admin_id, page.source_page_id)


def update_public_page_meta(
    db: Session,
    admin_id: str,
    public_page_id: str,
    *,
    title=_UNSET,
    summary=_UNSET,
    category_id=_UNSET,
    tags=_UNSET,
) -> KnowledgePage:
    page = db.get(KnowledgePage, public_page_id)
    if page is None or page.owner_key != PUBLIC_OWNER_KEY:
        raise KnowledgeNotFound("公共知识页不存在")
    if page.status == PageStatus.ARCHIVED.value:
        raise KnowledgeConflict("公共知识页已下架，不能修改")
    old_title = page.title
    if title is not _UNSET and title is not None:
        value = str(title).strip()[:255]
        if not value:
            raise KnowledgeError("知识页标题不能为空")
        page.title = value
    if summary is not _UNSET and summary is not None:
        page.summary = str(summary).strip()
    if category_id is not _UNSET:
        page.category_id = _validate_public_category(db, category_id or None)
    if tags is not _UNSET and tags is not None:
        set_page_tags(db, page.id, PUBLIC_OWNER_KEY, [str(t) for t in tags], source="admin")
    page.updated_at = now()
    db.commit()
    db.refresh(page)
    if page.title != old_title:
        from .rag_sync import update_shadow_metadata

        update_shadow_metadata(db, page)
    return page
