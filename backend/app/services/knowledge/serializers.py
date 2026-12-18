"""知识库 API 序列化与标签/分类辅助。"""

from __future__ import annotations

from uuid import uuid4

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ...knowledge_status import PageStatus, VersionStatus
from ...models import (
    Document,
    KnowledgeCategory,
    KnowledgeCollection,
    KnowledgeCollectionPage,
    KnowledgePage,
    KnowledgePageTag,
    KnowledgePageVersion,
    KnowledgeTag,
)
from ..documents.knowledge_access import PUBLIC_OWNER_KEY


def normalize_name(value: str) -> str:
    return " ".join((value or "").strip().lower().split())


def category_map(db: Session, owner_key: str) -> dict[str, KnowledgeCategory]:
    rows = db.execute(
        select(KnowledgeCategory).where(KnowledgeCategory.owner_key == owner_key)
    ).scalars().all()
    return {row.id: row for row in rows}


def category_path(cat: KnowledgeCategory | None, cats: dict[str, KnowledgeCategory]) -> str:
    if cat is None:
        return ""
    parent = cats.get(cat.parent_id) if cat.parent_id else None
    return f"{parent.name} / {cat.name}" if parent else cat.name


def serialize_category(cat: KnowledgeCategory, page_count: int = 0, children: list[dict] | None = None) -> dict:
    return {
        "id": cat.id,
        "parent_id": cat.parent_id,
        "name": cat.name,
        "description": cat.description,
        "aliases": list(cat.aliases or []),
        "sort_order": cat.sort_order,
        "status": cat.status,
        "created_by": cat.created_by,
        "page_count": page_count,
        "children": children or [],
        "created_at": cat.created_at,
        "updated_at": cat.updated_at,
    }


def page_tag_names(db: Session, page_id: str) -> list[str]:
    rows = db.execute(
        select(KnowledgeTag.name)
        .join(KnowledgePageTag, KnowledgePageTag.tag_id == KnowledgeTag.id)
        .where(KnowledgePageTag.page_id == page_id)
        .order_by(KnowledgeTag.name)
    ).scalars().all()
    return list(rows)


def ensure_tags(db: Session, owner_key: str, names: list[str], source: str = "user") -> list[KnowledgeTag]:
    result: list[KnowledgeTag] = []
    cleaned: list[str] = []
    for raw in names or []:
        name = str(raw or "").strip().lstrip("#")[:64]
        if not name:
            continue
        norm = normalize_name(name)
        if norm and norm not in {normalize_name(x) for x in cleaned}:
            cleaned.append(name)
    if not cleaned:
        return []
    existing = {
        row.normalized_name: row
        for row in db.execute(
            select(KnowledgeTag).where(KnowledgeTag.owner_key == owner_key)
        ).scalars().all()
    }
    for name in cleaned:
        norm = normalize_name(name)
        tag = existing.get(norm)
        if tag is None:
            tag = KnowledgeTag(
                id=str(uuid4()), owner_key=owner_key, name=name, normalized_name=norm
            )
            db.add(tag)
            db.flush()
            existing[norm] = tag
        result.append(tag)
    return result


def set_page_tags(db: Session, page_id: str, owner_key: str, names: list[str], source: str = "user") -> None:
    tags = ensure_tags(db, owner_key, names, source=source)
    db.execute(delete(KnowledgePageTag).where(KnowledgePageTag.page_id == page_id))
    for tag in tags:
        db.add(
            KnowledgePageTag(
                page_id=page_id, tag_id=tag.id, source=source
            )
        )
    db.flush()


def page_collections(db: Session, page_id: str) -> list[KnowledgeCollection]:
    return list(
        db.execute(
            select(KnowledgeCollection)
            .join(
                KnowledgeCollectionPage,
                KnowledgeCollectionPage.collection_id == KnowledgeCollection.id,
            )
            .where(KnowledgeCollectionPage.page_id == page_id)
            .order_by(KnowledgeCollectionPage.sort_order, KnowledgeCollection.title)
        ).scalars().all()
    )


def serialize_version(version: KnowledgePageVersion) -> dict:
    return {
        "id": version.id,
        "page_id": version.page_id,
        "version_no": version.version_no,
        "base_version_id": version.base_version_id,
        "status": version.status,
        "content_type": version.content_type,
        "markdown_content": version.markdown_content,
        "bundle_id": version.bundle_id,
        "html_entry_path": version.html_entry_path,
        "meta_snapshot": version.meta_snapshot or {},
        "change_summary": version.change_summary or "",
        "preflight": version.preflight_json or {},
        "created_by_type": version.created_by_type,
        "source_conversation_id": version.source_conversation_id,
        "source_run_id": version.source_run_id,
        "source_message_id": version.source_message_id,
        "source_import_id": version.source_import_id,
        "confirmed_by": version.confirmed_by,
        "confirmed_at": version.confirmed_at,
        "created_at": version.created_at,
        "updated_at": version.updated_at,
    }


_UNSET = object()


def normalize_index_status(doc_status: str | None, index_status: str | None) -> str | None:
    if index_status in {"ready", "pending", "failed"}:
        return index_status
    if doc_status == "ready":
        return "ready"
    if doc_status in {"processing", "uploaded", "parsing"}:
        return "pending"
    if doc_status == "failed":
        return "failed"
    return None


def _index_info(doc_status: str | None, index_status: str | None, error: str | None) -> tuple[str | None, str | None]:
    """把影子文档状态归一为徽标状态，并在失败时附带精简后的错误原因。"""
    status = normalize_index_status(doc_status, index_status)
    detail = (error or "").strip()[:300] or None if status == "failed" else None
    return status, detail


def page_index_info(db: Session, page_id: str) -> tuple[str | None, str | None]:
    """当前生效影子文档（非归档）的索引状态与失败原因。"""
    row = db.execute(
        select(Document.status, Document.index_status, Document.error)
        .where(
            Document.source_kind == "knowledge_page",
            Document.source_page_id == page_id,
            Document.status != "archived",
        )
        .order_by(Document.created_at.desc())
        .limit(1)
    ).first()
    if row is None:
        return None, None
    return _index_info(row.status, row.index_status, row.error)


def page_index_status(db: Session, page_id: str) -> str | None:
    """当前生效影子文档（非归档）的索引状态，供页面显示索引徽标。"""
    return page_index_info(db, page_id)[0]


def index_info_map(db: Session, page_ids: list[str]) -> dict[str, tuple[str | None, str | None]]:
    """批量读取页面索引状态与失败原因，避免列表页逐篇查询。"""
    if not page_ids:
        return {}
    rows = db.execute(
        select(
            Document.source_page_id,
            Document.status,
            Document.index_status,
            Document.error,
        )
        .where(
            Document.source_kind == "knowledge_page",
            Document.source_page_id.in_(page_ids),
            Document.status != "archived",
        )
        .order_by(Document.created_at.desc())
    ).all()
    result: dict[str, tuple[str | None, str | None]] = {}
    for row in rows:
        if row.source_page_id in result:
            continue
        result[row.source_page_id] = _index_info(row.status, row.index_status, row.error)
    return result


def index_status_map(db: Session, page_ids: list[str]) -> dict[str, str | None]:
    """兼容旧调用：只返回索引状态。"""
    return {page_id: info[0] for page_id, info in index_info_map(db, page_ids).items()}


def publication_map(db: Session, page_ids: list[str]) -> dict[str, KnowledgePage]:
    """批量查询个人页对应的活跃公共副本（owner_key='public'）。"""
    if not page_ids:
        return {}
    rows = db.execute(
        select(KnowledgePage)
        .where(
            KnowledgePage.owner_key == PUBLIC_OWNER_KEY,
            KnowledgePage.source_page_id.in_(page_ids),
            KnowledgePage.status != PageStatus.ARCHIVED.value,
        )
        .order_by(KnowledgePage.published_at.desc())
    ).scalars().all()
    result: dict[str, KnowledgePage] = {}
    for row in rows:
        if row.source_page_id and row.source_page_id not in result:
            result[row.source_page_id] = row
    return result


def serialize_page(
    db: Session,
    page: KnowledgePage,
    *,
    current_version: KnowledgePageVersion | None = None,
    index_status: str | None | object = _UNSET,
    index_error: str | None | object = _UNSET,
    publications: dict[str, KnowledgePage] | object = _UNSET,
) -> dict:
    cats = category_map(db, page.owner_key)
    cat = cats.get(page.category_id) if page.category_id else None
    version = current_version
    if version is None and page.current_published_version_id:
        version = db.get(KnowledgePageVersion, page.current_published_version_id)
    pending = db.get(KnowledgePageVersion, page.pending_version_id) if page.pending_version_id else None
    version_no = version.version_no if version else (pending.version_no if pending else 0)
    if index_status is _UNSET or index_error is _UNSET:
        resolved_status, resolved_error = page_index_info(db, page.id)
        if index_status is _UNSET:
            index_status = resolved_status
        if index_error is _UNSET:
            index_error = resolved_error
    is_public_copy = page.owner_key == PUBLIC_OWNER_KEY
    publication = None
    if not is_public_copy:
        if publications is _UNSET:
            pub = publication_map(db, [page.id]).get(page.id)
        else:
            pub = (publications or {}).get(page.id)
        if pub is not None:
            publication = {
                "page_id": pub.id,
                "version_id": pub.current_published_version_id,
                "source_version_id": pub.source_version_id,
                "outdated": bool(
                    page.current_published_version_id
                    and pub.source_version_id != page.current_published_version_id
                ),
                "published_by": pub.published_by,
                "updated_at": pub.updated_at,
            }
    return {
        "id": page.id,
        "title": page.title,
        "summary": page.summary,
        "format": page.format,
        "status": page.status,
        "visibility": page.visibility,
        "category_id": page.category_id,
        "category_name": cat.name if cat else "",
        "category_path": category_path(cat, cats),
        "tags": page_tag_names(db, page.id),
        "collections": [{"id": c.id, "title": c.title} for c in page_collections(db, page.id)],
        "current_published_version_id": page.current_published_version_id,
        "pending_version_id": page.pending_version_id,
        "has_pending": bool(page.pending_version_id),
        "version_no": version_no,
        "latest_version_no": pending.version_no if pending else version_no,
        "source_type": version.created_by_type if version else (pending.created_by_type if pending else ""),
        "created_at": page.created_at,
        "updated_at": page.updated_at,
        "published_at": page.published_at,
        "archived_at": page.archived_at,
        "index_status": index_status,
        "index_error": index_error,
        "scope": "public" if is_public_copy else "personal",
        "is_public_copy": is_public_copy,
        "source_page_id": page.source_page_id,
        "source_version_id": page.source_version_id,
        "published_by": page.published_by,
        "publication": publication,
        "readonly": is_public_copy,
    }
