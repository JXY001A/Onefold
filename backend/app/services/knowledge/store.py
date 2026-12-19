"""知识页与版本的基础读写。"""

from __future__ import annotations

from uuid import uuid4

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from ...knowledge_status import (
    CreatorType,
    PageFormat,
    PageStatus,
    VersionStatus,
    Visibility,
)
from ...models import (
    KnowledgeCategory,
    KnowledgeCollectionPage,
    KnowledgePage,
    KnowledgePageSource,
    KnowledgePageVersion,
    now,
)
from ..documents.knowledge_access import PUBLIC_OWNER_KEY
from .errors import KnowledgeConflict, KnowledgeError, KnowledgeNotFound
from ..charts.markdown import validate_chart_markdown
from .serializers import (
    category_map,
    index_info_map,
    normalize_name,
    page_tag_names,
    publication_map,
    serialize_page,
    serialize_version,
    set_page_tags,
)

_UNSET = object()


def _validate_category(db: Session, owner_key: str, category_id: str | None) -> str | None:
    if category_id is None or category_id == "":
        return None
    cat = db.get(KnowledgeCategory, category_id)
    if cat is None or cat.owner_key != owner_key or cat.status != "active":
        raise KnowledgeError("分类不存在或已归档")
    return cat.id


def _check_page(db: Session, owner_key: str, page_id: str) -> KnowledgePage:
    page = db.get(KnowledgePage, page_id)
    if page is None or page.owner_key != owner_key:
        raise KnowledgeNotFound("知识页不存在")
    return page


def _check_version(db: Session, page: KnowledgePage, version_id: str) -> KnowledgePageVersion:
    version = db.get(KnowledgePageVersion, version_id)
    if version is None or version.page_id != page.id:
        raise KnowledgeNotFound("版本不存在")
    return version


def _next_version_no(db: Session, page_id: str) -> int:
    value = db.execute(
        select(func.max(KnowledgePageVersion.version_no)).where(
            KnowledgePageVersion.page_id == page_id
        )
    ).scalar_one()
    return int(value or 0) + 1


def _meta_snapshot(db: Session, page: KnowledgePage) -> dict:
    return {
        "title": page.title,
        "summary": page.summary,
        "format": page.format,
        "category_id": page.category_id,
        "tags": page_tag_names(db, page.id),
        "visibility": page.visibility,
    }


def create_page(
    db: Session,
    owner_key: str,
    *,
    title: str,
    format: str = PageFormat.MARKDOWN.value,
    summary: str = "",
    category_id: str | None = None,
    markdown_content: str | None = None,
    bundle_id: str | None = None,
    html_entry_path: str | None = None,
    tags: list[str] | None = None,
    collection_ids: list[str] | None = None,
    change_summary: str = "",
    created_by_type: str = CreatorType.USER.value,
    source_conversation_id: str | None = None,
    source_run_id: str | None = None,
    source_message_id: str | None = None,
    source_import_id: str | None = None,
    source_type: str | None = None,
    source_id: str | None = None,
    status: str = PageStatus.INBOX.value,
) -> tuple[KnowledgePage, KnowledgePageVersion]:
    if owner_key == PUBLIC_OWNER_KEY:
        raise KnowledgeError("公共知识页只能由管理员通过公共发布接口创建")
    title = (title or "").strip()[:255]
    if not title:
        raise KnowledgeError("知识页标题不能为空")
    if format not in {item.value for item in PageFormat}:
        raise KnowledgeError("内容格式只支持 markdown / html")
    if status not in {PageStatus.INBOX.value, PageStatus.DRAFT.value}:
        status = PageStatus.INBOX.value
    category_id = _validate_category(db, owner_key, category_id)
    if format == PageFormat.MARKDOWN.value and markdown_content:
        try:
            validate_chart_markdown(markdown_content)
        except ValueError as exc:
            raise KnowledgeError(str(exc)) from exc
    page_id = str(uuid4())
    version_id = str(uuid4())
    timestamp = now()
    page = KnowledgePage(
        id=page_id,
        owner_key=owner_key,
        title=title,
        summary=(summary or "").strip(),
        format=format,
        category_id=category_id,
        status=status,
        visibility=Visibility.PRIVATE.value,
        pending_version_id=version_id,
        created_at=timestamp,
        updated_at=timestamp,
    )
    db.add(page)
    db.flush()
    version = KnowledgePageVersion(
        id=version_id,
        page_id=page_id,
        version_no=1,
        base_version_id=None,
        status=VersionStatus.PENDING.value,
        content_type=format,
        markdown_content=markdown_content if format == PageFormat.MARKDOWN.value else None,
        bundle_id=bundle_id,
        html_entry_path=html_entry_path,
        meta_snapshot={
            "title": title,
            "summary": page.summary,
            "format": format,
            "category_id": category_id,
            "tags": list(tags or []),
            "visibility": page.visibility,
        },
        change_summary=(change_summary or "创建知识页草稿").strip(),
        created_by_type=created_by_type,
        source_conversation_id=source_conversation_id,
        source_run_id=source_run_id,
        source_message_id=source_message_id,
        source_import_id=source_import_id,
        created_at=timestamp,
        updated_at=timestamp,
    )
    db.add(version)
    if tags:
        set_page_tags(db, page_id, owner_key, tags)
    for cid in collection_ids or []:
        from ...models import KnowledgeCollection

        coll = db.get(KnowledgeCollection, cid)
        if coll is not None and coll.owner_key == owner_key:
            db.add(KnowledgeCollectionPage(collection_id=cid, page_id=page_id, sort_order=0, added_at=timestamp))
    if source_type and source_id:
        db.add(
            KnowledgePageSource(
                id=str(uuid4()),
                page_id=page_id,
                version_id=version_id,
                source_type=source_type,
                source_id=str(source_id),
                created_at=timestamp,
            )
        )
    db.commit()
    db.refresh(page)
    db.refresh(version)
    return page, version


def list_pages(
    db: Session,
    owner_key: str,
    *,
    status: str | None = None,
    category_id: str | None = None,
    collection_id: str | None = None,
    tag: str | None = None,
    q: str | None = None,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[dict], int]:
    query = select(KnowledgePage).where(KnowledgePage.owner_key == owner_key)
    if status:
        if status == "inbox":
            query = query.where(KnowledgePage.status == PageStatus.INBOX.value)
        elif status == "draft":
            query = query.where(KnowledgePage.status == PageStatus.DRAFT.value)
        elif status == "published":
            query = query.where(KnowledgePage.status == PageStatus.PUBLISHED.value)
        elif status == "archived":
            query = query.where(KnowledgePage.status == PageStatus.ARCHIVED.value)
    else:
        query = query.where(KnowledgePage.status != PageStatus.ARCHIVED.value)
    if category_id:
        cat_ids = [category_id]
        children = db.execute(
            select(KnowledgeCategory.id).where(
                KnowledgeCategory.owner_key == owner_key,
                KnowledgeCategory.parent_id == category_id,
            )
        ).scalars().all()
        cat_ids.extend(children)
        query = query.where(KnowledgePage.category_id.in_(cat_ids))
    if collection_id:
        page_ids = select(KnowledgeCollectionPage.page_id).where(
            KnowledgeCollectionPage.collection_id == collection_id
        )
        query = query.where(KnowledgePage.id.in_(page_ids))
    if tag:
        from ...models import KnowledgePageTag, KnowledgeTag

        norm = normalize_name(tag)
        page_ids = (
            select(KnowledgePageTag.page_id)
            .join(KnowledgeTag, KnowledgeTag.id == KnowledgePageTag.tag_id)
            .where(KnowledgeTag.owner_key == owner_key, KnowledgeTag.normalized_name == norm)
        )
        query = query.where(KnowledgePage.id.in_(page_ids))
    if q:
        pattern = f"%{q.strip()}%"
        version_ids = select(KnowledgePageVersion.page_id).where(
            KnowledgePageVersion.markdown_content.ilike(pattern)
        )
        query = query.where(
            or_(
                KnowledgePage.title.ilike(pattern),
                KnowledgePage.summary.ilike(pattern),
                KnowledgePage.id.in_(version_ids),
            )
        )
    total = db.execute(
        select(func.count()).select_from(query.subquery())
    ).scalar_one()
    rows = db.execute(
        query.order_by(KnowledgePage.updated_at.desc()).limit(max(1, min(limit, 200))).offset(max(0, offset))
    ).scalars().all()
    page_ids = [row.id for row in rows]
    infos = index_info_map(db, page_ids)
    publications = publication_map(db, page_ids)
    return [
        serialize_page(
            db,
            row,
            index_status=(infos.get(row.id) or (None, None))[0],
            index_error=(infos.get(row.id) or (None, None))[1],
            publications=publications,
        )
        for row in rows
    ], int(total or 0)


def get_page(db: Session, owner_key: str, page_id: str) -> KnowledgePage:
    return _check_page(db, owner_key, page_id)


def get_page_detail(db: Session, owner_key: str, page_id: str) -> dict:
    page = _check_page(db, owner_key, page_id)
    data = serialize_page(db, page)
    current = None
    if page.current_published_version_id:
        current = db.get(KnowledgePageVersion, page.current_published_version_id)
        if current is not None:
            data["content"] = serialize_version(current)
    pending = None
    if page.pending_version_id:
        pending = db.get(KnowledgePageVersion, page.pending_version_id)
        if pending is not None:
            data["pending"] = serialize_version(pending)
    data["current_version"] = data.get("content")
    return data


def update_page_meta(
    db: Session,
    owner_key: str,
    page_id: str,
    *,
    title=_UNSET,
    summary=_UNSET,
    category_id=_UNSET,
    visibility=_UNSET,
    tags=_UNSET,
) -> KnowledgePage:
    page = _check_page(db, owner_key, page_id)
    if page.owner_key == PUBLIC_OWNER_KEY:
        raise KnowledgeConflict("公共知识页为只读快照，不能通过普通接口修改")
    old_title = page.title
    old_visibility = page.visibility
    if title is not _UNSET and title is not None:
        value = str(title).strip()[:255]
        if not value:
            raise KnowledgeError("知识页标题不能为空")
        page.title = value
    if summary is not _UNSET and summary is not None:
        page.summary = str(summary).strip()
    if category_id is not _UNSET:
        # category_id 传空字符串/None 都表示移出分类
        page.category_id = _validate_category(db, owner_key, category_id or None)
    if visibility is not _UNSET and visibility is not None:
        if visibility not in {v.value for v in Visibility}:
            raise KnowledgeError("可见范围只支持 private / public")
        if visibility == Visibility.PUBLIC.value:
            raise KnowledgeError("公开到公共知识库需由管理员发布，个人页仅支持 private")
        page.visibility = Visibility.PRIVATE.value
    if tags is not _UNSET and tags is not None:
        set_page_tags(db, page_id, owner_key, [str(t) for t in tags])
    page.updated_at = now()
    db.commit()
    db.refresh(page)
    if page.status == PageStatus.PUBLISHED.value and page.current_published_version_id:
        if page.visibility != old_visibility:
            from .rag_sync import sync_published_page

            sync_published_page(db, page)
            db.refresh(page)
        elif page.title != old_title:
            from .rag_sync import update_shadow_metadata

            update_shadow_metadata(db, page)
    return page


def delete_page(db: Session, owner_key: str, page_id: str) -> None:
    """删除知识页及其版本、关联关系、资源包与 RAG 影子索引。"""
    import shutil

    from ...config import settings
    from ...models import (
        Chunk,
        ConversationKnowledgeRef,
        Document,
        KnowledgeBundle,
        KnowledgeBundleFile,
        KnowledgePageTag,
    )

    page = _check_page(db, owner_key, page_id)
    if page.owner_key == PUBLIC_OWNER_KEY:
        raise KnowledgeConflict("公共知识页不能删除，请由管理员执行下架")
    versions = db.execute(
        select(KnowledgePageVersion).where(KnowledgePageVersion.page_id == page.id)
    ).scalars().all()
    bundle_ids = {version.bundle_id for version in versions if version.bundle_id}

    doc_ids = db.execute(
        select(Document.id).where(
            Document.source_kind == "knowledge_page",
            Document.source_page_id == page.id,
        )
    ).scalars().all()
    if doc_ids:
        from ...models import DocumentJob

        db.execute(delete(Chunk).where(Chunk.document_id.in_(doc_ids)))
        db.execute(delete(DocumentJob).where(DocumentJob.document_id.in_(doc_ids)))
        db.execute(delete(Document).where(Document.id.in_(doc_ids)))
    db.execute(delete(KnowledgePageTag).where(KnowledgePageTag.page_id == page.id))
    db.execute(delete(KnowledgeCollectionPage).where(KnowledgeCollectionPage.page_id == page.id))
    db.execute(delete(KnowledgePageSource).where(KnowledgePageSource.page_id == page.id))
    db.execute(delete(ConversationKnowledgeRef).where(ConversationKnowledgeRef.page_id == page.id))
    db.execute(delete(KnowledgePageVersion).where(KnowledgePageVersion.page_id == page.id))
    db.flush()
    db.delete(page)

    cleanup_bundles: list[str] = []
    for bundle_id in bundle_ids:
        still_used = db.execute(
            select(func.count(KnowledgePageVersion.id)).where(
                KnowledgePageVersion.bundle_id == bundle_id
            )
        ).scalar_one()
        if still_used:
            continue
        db.execute(delete(KnowledgeBundleFile).where(KnowledgeBundleFile.bundle_id == bundle_id))
        db.execute(delete(KnowledgeBundle).where(KnowledgeBundle.id == bundle_id))
        cleanup_bundles.append(bundle_id)
    db.commit()
    for bundle_id in cleanup_bundles:
        shutil.rmtree(settings.data_dir / "knowledge" / "bundles" / bundle_id, ignore_errors=True)


def delete_pages(db: Session, owner_key: str, page_ids: list[str]) -> list[str]:
    deleted: list[str] = []
    for page_id in dict.fromkeys(str(item) for item in page_ids if str(item).strip()):
        page = db.get(KnowledgePage, page_id)
        if page is None or page.owner_key != owner_key:
            continue
        delete_page(db, owner_key, page_id)
        deleted.append(page_id)
    return deleted


def get_version(db: Session, owner_key: str, page_id: str, version_id: str) -> KnowledgePageVersion:
    page = _check_page(db, owner_key, page_id)
    return _check_version(db, page, version_id)


def create_pending_version(
    db: Session,
    owner_key: str,
    page_id: str,
    *,
    content_type: str | None = None,
    markdown_content: str | None = None,
    bundle_id: str | None = None,
    html_entry_path: str | None = None,
    change_summary: str = "",
    created_by_type: str = CreatorType.AGENT.value,
    base_version_id: str | None = None,
    source_conversation_id: str | None = None,
    source_run_id: str | None = None,
    source_message_id: str | None = None,
    source_import_id: str | None = None,
) -> KnowledgePageVersion:
    page = _check_page(db, owner_key, page_id)
    if content_type == PageFormat.MARKDOWN.value and markdown_content is not None:
        try:
            validate_chart_markdown(markdown_content)
        except ValueError as exc:
            raise KnowledgeError(str(exc)) from exc
    timestamp = now()
    pending = db.get(KnowledgePageVersion, page.pending_version_id) if page.pending_version_id else None
    if pending is not None and pending.status == VersionStatus.PENDING.value:
        # 同一页面只保留一个待确认候选：继续修改时更新该 pending
        if content_type is not None:
            pending.content_type = content_type
        if markdown_content is not None:
            pending.markdown_content = markdown_content
        if bundle_id is not None:
            pending.bundle_id = bundle_id
        if html_entry_path is not None:
            pending.html_entry_path = html_entry_path
        if change_summary:
            pending.change_summary = change_summary
        pending.created_by_type = created_by_type
        if source_conversation_id is not None:
            pending.source_conversation_id = source_conversation_id
        if source_run_id is not None:
            pending.source_run_id = source_run_id
        if source_message_id is not None:
            pending.source_message_id = source_message_id
        if source_import_id is not None:
            pending.source_import_id = source_import_id
        pending.meta_snapshot = _meta_snapshot(db, page)
        pending.updated_at = timestamp
        page.updated_at = timestamp
        db.commit()
        db.refresh(pending)
        return pending
    version_id = str(uuid4())
    fmt = content_type or page.format
    version = KnowledgePageVersion(
        id=version_id,
        page_id=page_id,
        version_no=_next_version_no(db, page_id),
        base_version_id=base_version_id if base_version_id is not None else page.current_published_version_id,
        status=VersionStatus.PENDING.value,
        content_type=fmt,
        markdown_content=markdown_content if fmt == PageFormat.MARKDOWN.value else None,
        bundle_id=bundle_id,
        html_entry_path=html_entry_path,
        meta_snapshot=_meta_snapshot(db, page),
        change_summary=(change_summary or "创建待确认版本").strip(),
        created_by_type=created_by_type,
        source_conversation_id=source_conversation_id,
        source_run_id=source_run_id,
        source_message_id=source_message_id,
        source_import_id=source_import_id,
        created_at=timestamp,
        updated_at=timestamp,
    )
    db.add(version)
    page.pending_version_id = version_id
    if page.status == PageStatus.INBOX.value:
        page.status = PageStatus.DRAFT.value
    page.updated_at = timestamp
    db.commit()
    db.refresh(version)
    return version


def list_versions(db: Session, owner_key: str, page_id: str) -> list[dict]:
    _check_page(db, owner_key, page_id)
    rows = db.execute(
        select(KnowledgePageVersion)
        .where(KnowledgePageVersion.page_id == page_id)
        .order_by(KnowledgePageVersion.version_no.desc())
    ).scalars().all()
    return [serialize_version(row) for row in rows]


def read_version_content(db: Session, owner_key: str, version_id: str) -> tuple[KnowledgePage, KnowledgePageVersion]:
    version = db.get(KnowledgePageVersion, version_id)
    if version is None:
        raise KnowledgeNotFound("版本不存在")
    page = _check_page(db, owner_key, version.page_id)
    return page, version


def delete_pending_version(db: Session, page: KnowledgePage) -> None:
    if page.pending_version_id:
        pending = db.get(KnowledgePageVersion, page.pending_version_id)
        if pending is not None and pending.status == VersionStatus.PENDING.value:
            pending.status = VersionStatus.DISCARDED.value
            pending.updated_at = now()
        page.pending_version_id = None
