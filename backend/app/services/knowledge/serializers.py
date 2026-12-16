"""知识库 API 序列化与标签/分类辅助。"""

from __future__ import annotations

from uuid import uuid4

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ...knowledge_status import PageStatus, VersionStatus
from ...models import (
    KnowledgeCategory,
    KnowledgeCollection,
    KnowledgeCollectionPage,
    KnowledgePage,
    KnowledgePageTag,
    KnowledgePageVersion,
    KnowledgeTag,
)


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


def serialize_page(db: Session, page: KnowledgePage, *, current_version: KnowledgePageVersion | None = None) -> dict:
    cats = category_map(db, page.owner_key)
    cat = cats.get(page.category_id) if page.category_id else None
    version = current_version
    if version is None and page.current_published_version_id:
        version = db.get(KnowledgePageVersion, page.current_published_version_id)
    pending = db.get(KnowledgePageVersion, page.pending_version_id) if page.pending_version_id else None
    version_no = version.version_no if version else (pending.version_no if pending else 0)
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
    }
