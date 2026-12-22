"""分类树、专题集与标签管理。"""

from __future__ import annotations

from uuid import uuid4

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ...knowledge_status import MAX_CATEGORY_DEPTH
from ...models import (
    KnowledgeCategory,
    KnowledgeCollection,
    KnowledgeCollectionPage,
    KnowledgePage,
    KnowledgePageTag,
    KnowledgePageVersion,
    KnowledgeTag,
    KnowledgeBundle,
    KnowledgeBundleFile,
    KnowledgePageSource,
    ConversationKnowledgeRef,
    KnowledgeImportBatch,
    now,
)
from .errors import KnowledgeConflict, KnowledgeError, KnowledgeNotFound
from .serializers import normalize_name, serialize_category
from .serializers import page_tag_names, page_collections, serialize_page, serialize_version, category_map, category_path, ensure_tags, set_page_tags


def _ensure_category(db: Session, owner_key: str, category_id: str | None) -> KnowledgeCategory | None:
    if not category_id:
        return None
    cat = db.get(KnowledgeCategory, category_id)
    if cat is None or cat.owner_key != owner_key or cat.status != "active":
        raise KnowledgeError("分类不存在或已归档")
    return cat


def _depth_of(db: Session, cat: KnowledgeCategory) -> int:
    depth = 1
    parent_id = cat.parent_id
    seen: set[str] = {cat.id}
    while parent_id:
        if parent_id in seen:
            raise KnowledgeError("分类层级存在循环")
        seen.add(parent_id)
        parent = db.get(KnowledgeCategory, parent_id)
        if parent is None:
            break
        depth += 1
        parent_id = parent.parent_id
    return depth


def _check_name(db: Session, owner_key: str, parent_id: str | None, name: str, exclude_id: str | None = None) -> None:
    norm = normalize_name(name)
    if not norm:
        raise KnowledgeError("分类名称不能为空")
    query = select(KnowledgeCategory).where(
        KnowledgeCategory.owner_key == owner_key,
        KnowledgeCategory.normalized_name == norm,
    )
    if parent_id is None:
        query = query.where(KnowledgeCategory.parent_id.is_(None))
    else:
        query = query.where(KnowledgeCategory.parent_id == parent_id)
    rows = db.execute(query).scalars().all()
    for row in rows:
        if row.id != exclude_id and row.status == "active":
            raise KnowledgeConflict("同级分类下已存在同名分类")


def list_categories(db: Session, owner_key: str, *, include_archived: bool = False) -> list[dict]:
    rows = db.execute(
        select(KnowledgeCategory)
        .where(
            KnowledgeCategory.owner_key == owner_key,
            *( [] if include_archived else [KnowledgeCategory.status == "active"] ),
        )
        .order_by(KnowledgeCategory.sort_order, KnowledgeCategory.name)
    ).scalars().all()
    counts = dict(
        db.execute(
            select(KnowledgePage.category_id, func.count(KnowledgePage.id))
            .where(KnowledgePage.owner_key == owner_key, KnowledgePage.status != "archived")
            .group_by(KnowledgePage.category_id)
        ).all()
    )
    by_parent: dict[str | None, list[KnowledgeCategory]] = {}
    for row in rows:
        by_parent.setdefault(row.parent_id, []).append(row)
    def build(parent_id: str | None) -> list[dict]:
        out = []
        for cat in by_parent.get(parent_id, []):
            children = build(cat.id)
            out.append(serialize_category(cat, int(counts.get(cat.id, 0)), children))
        return out
    return build(None)


def get_category_tree_map(db: Session, owner_key: str) -> list[KnowledgeCategory]:
    return list(
        db.execute(
            select(KnowledgeCategory).where(KnowledgeCategory.owner_key == owner_key)
        ).scalars().all()
    )


def create_category(
    db: Session,
    owner_key: str,
    *,
    name: str,
    parent_id: str | None = None,
    description: str = "",
    aliases: list[str] | None = None,
    created_by: str = "user",
    sort_order: int = 0,
) -> KnowledgeCategory:
    name = (name or "").strip()[:80]
    if not name:
        raise KnowledgeError("分类名称不能为空")
    parent = None
    if parent_id:
        parent = _ensure_category(db, owner_key, parent_id)
        if parent is not None and parent.parent_id is not None:
            raise KnowledgeError(f"分类最多 {MAX_CATEGORY_DEPTH} 层，不能在二级分类下继续新建")
    _check_name(db, owner_key, parent_id, name)
    cat = KnowledgeCategory(
        id=str(uuid4()),
        owner_key=owner_key,
        parent_id=parent_id,
        name=name,
        normalized_name=normalize_name(name),
        description=(description or "").strip(),
        aliases=[str(a).strip() for a in (aliases or []) if str(a).strip()],
        sort_order=sort_order,
        status="active",
        created_by=created_by,
        created_at=now(),
        updated_at=now(),
    )
    db.add(cat)
    db.commit()
    db.refresh(cat)
    return cat


def reorder_categories(
    db: Session,
    owner_key: str,
    *,
    parent_id: str | None,
    ordered_ids: list[str],
) -> None:
    """按前端拖拽结果重排同一级分类；只修改 sort_order，不改变父子关系。"""
    if not ordered_ids:
        raise KnowledgeError("分类排序不能为空")
    if parent_id:
        _ensure_category(db, owner_key, parent_id)
    query = select(KnowledgeCategory).where(
        KnowledgeCategory.owner_key == owner_key,
        KnowledgeCategory.status == "active",
    )
    if parent_id is None:
        query = query.where(KnowledgeCategory.parent_id.is_(None))
    else:
        query = query.where(KnowledgeCategory.parent_id == parent_id)
    rows = db.execute(query).scalars().all()
    by_id = {row.id: row for row in rows}
    normalized: list[str] = []
    seen: set[str] = set()
    for category_id in ordered_ids:
        if category_id in seen:
            continue
        if category_id not in by_id:
            raise KnowledgeNotFound("分类不存在或已归档")
        seen.add(category_id)
        normalized.append(category_id)
    # 后端以当前同级分类为准，未出现在列表里的分类排到末尾，避免并发新增导致丢失
    normalized.extend(
        row.id
        for row in sorted(rows, key=lambda item: (item.sort_order, item.name))
        if row.id not in seen
    )
    for index, category_id in enumerate(normalized):
        row = by_id[category_id]
        row.sort_order = index
        row.updated_at = now()
    db.commit()


def update_category(db: Session, owner_key: str, category_id: str, **changes) -> KnowledgeCategory:
    cat = _ensure_category(db, owner_key, category_id)
    if cat is None:
        raise KnowledgeNotFound("分类不存在")
    if "name" in changes and changes["name"] is not None:
        name = str(changes["name"]).strip()[:80]
        if not name:
            raise KnowledgeError("分类名称不能为空")
        _check_name(db, owner_key, cat.parent_id, name, exclude_id=cat.id)
        cat.name = name
        cat.normalized_name = normalize_name(name)
    if "description" in changes and changes["description"] is not None:
        cat.description = str(changes["description"]).strip()
    if "aliases" in changes and changes["aliases"] is not None:
        cat.aliases = [str(a).strip() for a in changes["aliases"] if str(a).strip()]
    if "sort_order" in changes and changes["sort_order"] is not None:
        cat.sort_order = int(changes["sort_order"])
    if "status" in changes and changes["status"] is not None:
        status = str(changes["status"])
        if status not in ("active", "archived"):
            raise KnowledgeError("非法分类状态")
        cat.status = status
    cat.updated_at = now()
    db.commit()
    db.refresh(cat)
    return cat


def merge_category(db: Session, owner_key: str, source_id: str, target_id: str) -> int:
    if source_id == target_id:
        raise KnowledgeError("不能合并到自身")
    source = _ensure_category(db, owner_key, source_id)
    target = _ensure_category(db, owner_key, target_id)
    if source is None or target is None:
        raise KnowledgeNotFound("分类不存在")
    if source.parent_id is None and target.parent_id is not None:
        # 一级分类合并到二级分类会导致子分类超层级
        has_children = db.execute(
            select(KnowledgeCategory.id).where(KnowledgeCategory.parent_id == source.id).limit(1)
        ).first()
        if has_children:
            raise KnowledgeError("源分类下还有子分类，无法合并到二级分类")
    pages = db.execute(
        select(KnowledgePage).where(
            KnowledgePage.owner_key == owner_key,
            KnowledgePage.category_id == source_id,
        )
    ).scalars().all()
    for page in pages:
        page.category_id = target_id
        page.updated_at = now()
    children = db.execute(
        select(KnowledgeCategory).where(
            KnowledgeCategory.owner_key == owner_key,
            KnowledgeCategory.parent_id == source_id,
            KnowledgeCategory.id != source_id,
        )
    ).scalars().all()
    for child in children:
        if target.parent_id is not None:
            raise KnowledgeError("目标分类已是二级分类，不能接收子分类")
        # 同名冲突检查
        existing = db.execute(
            select(KnowledgeCategory).where(
                KnowledgeCategory.owner_key == owner_key,
                KnowledgeCategory.parent_id == target_id,
                KnowledgeCategory.normalized_name == child.normalized_name,
                KnowledgeCategory.status == "active",
                KnowledgeCategory.id != child.id,
            )
        ).scalar_one_or_none()
        if existing is not None:
            raise KnowledgeConflict(f"目标分类下已存在子分类「{child.name}」")
        child.parent_id = target_id
        child.updated_at = now()
    source.status = "archived"
    source.updated_at = now()
    db.commit()
    return len(pages)


def delete_category(db: Session, owner_key: str, category_id: str) -> None:
    cat = _ensure_category(db, owner_key, category_id)
    if cat is None:
        raise KnowledgeNotFound("分类不存在")
    page_count = db.execute(
        select(func.count(KnowledgePage.id)).where(
            KnowledgePage.owner_key == owner_key,
            KnowledgePage.category_id == category_id,
        )
    ).scalar_one()
    child_count = db.execute(
        select(func.count(KnowledgeCategory.id)).where(
            KnowledgeCategory.owner_key == owner_key,
            KnowledgeCategory.parent_id == category_id,
            KnowledgeCategory.status == "active",
        )
    ).scalar_one()
    if page_count or child_count:
        raise KnowledgeConflict("分类下仍有页面或子分类，请先归档或合并")
    db.delete(cat)
    db.commit()


def list_collections(db: Session, owner_key: str) -> list[dict]:
    rows = db.execute(
        select(KnowledgeCollection)
        .where(KnowledgeCollection.owner_key == owner_key, KnowledgeCollection.status == "active")
        .order_by(KnowledgeCollection.updated_at.desc(), KnowledgeCollection.title)
    ).scalars().all()
    counts = dict(
        db.execute(
            select(KnowledgeCollectionPage.collection_id, func.count(KnowledgeCollectionPage.page_id))
            .join(KnowledgePage, KnowledgePage.id == KnowledgeCollectionPage.page_id)
            .where(KnowledgePage.owner_key == owner_key)
            .group_by(KnowledgeCollectionPage.collection_id)
        ).all()
    )
    return [
        {
            "id": row.id,
            "title": row.title,
            "description": row.description,
            "kind": row.kind,
            "status": row.status,
            "page_count": int(counts.get(row.id, 0)),
            "created_at": row.created_at,
            "updated_at": row.updated_at,
        }
        for row in rows
    ]


def create_collection(
    db: Session,
    owner_key: str,
    *,
    title: str,
    description: str = "",
    kind: str = "manual",
) -> KnowledgeCollection:
    title = (title or "").strip()[:128]
    if not title:
        raise KnowledgeError("专题集名称不能为空")
    row = KnowledgeCollection(
        id=str(uuid4()),
        owner_key=owner_key,
        title=title,
        description=(description or "").strip(),
        kind=kind or "manual",
        status="active",
        created_at=now(),
        updated_at=now(),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def update_collection(db: Session, owner_key: str, collection_id: str, **changes) -> KnowledgeCollection:
    row = db.get(KnowledgeCollection, collection_id)
    if row is None or row.owner_key != owner_key:
        raise KnowledgeNotFound("专题集不存在")
    if "title" in changes and changes["title"] is not None:
        title = str(changes["title"]).strip()[:128]
        if not title:
            raise KnowledgeError("专题集名称不能为空")
        row.title = title
    if "description" in changes and changes["description"] is not None:
        row.description = str(changes["description"]).strip()
    if "status" in changes and changes["status"] is not None:
        if changes["status"] not in ("active", "archived"):
            raise KnowledgeError("非法专题集状态")
        row.status = changes["status"]
    row.updated_at = now()
    db.commit()
    db.refresh(row)
    return row


def add_page_to_collection(db: Session, owner_key: str, collection_id: str, page_id: str) -> None:
    coll = db.get(KnowledgeCollection, collection_id)
    page = db.get(KnowledgePage, page_id)
    if coll is None or coll.owner_key != owner_key:
        raise KnowledgeNotFound("专题集不存在")
    if page is None or page.owner_key != owner_key:
        raise KnowledgeNotFound("知识页不存在")
    existing = db.get(KnowledgeCollectionPage, (collection_id, page_id))
    if existing is None:
        max_order = db.execute(
            select(func.max(KnowledgeCollectionPage.sort_order)).where(
                KnowledgeCollectionPage.collection_id == collection_id
            )
        ).scalar()
        db.add(
            KnowledgeCollectionPage(
                collection_id=collection_id,
                page_id=page_id,
                sort_order=int(max_order or 0) + 1,
                added_at=now(),
            )
        )
        coll.updated_at = now()
        db.commit()


def remove_page_from_collection(db: Session, owner_key: str, collection_id: str, page_id: str) -> None:
    coll = db.get(KnowledgeCollection, collection_id)
    if coll is None or coll.owner_key != owner_key:
        raise KnowledgeNotFound("专题集不存在")
    row = db.get(KnowledgeCollectionPage, (collection_id, page_id))
    if row is not None:
        db.delete(row)
        coll.updated_at = now()
        db.commit()


def list_tags(db: Session, owner_key: str) -> list[dict]:
    rows = db.execute(
        select(KnowledgeTag, func.count(KnowledgePageTag.page_id))
        .outerjoin(
            KnowledgePageTag,
            (KnowledgePageTag.tag_id == KnowledgeTag.id),
        )
        .where(KnowledgeTag.owner_key == owner_key)
        .group_by(KnowledgeTag.id)
        .order_by(func.count(KnowledgePageTag.page_id).desc(), KnowledgeTag.name)
    ).all()
    return [
        {"id": tag.id, "name": tag.name, "page_count": int(count or 0)}
        for tag, count in rows
    ]
