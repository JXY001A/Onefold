"""知识库调整方案：整体校验与事务内执行。

Agent 通过一次 apply_plan 提交完整操作序列（新建分类 -> 归类页面 -> 合并/删除分类 ->
归档/恢复），校验通过后只生成一张确认卡片；确认时在单个事务中执行全部操作，任一失败整体回滚。
"""

from __future__ import annotations

from uuid import uuid4

from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from ...knowledge_status import PageStatus
from ...models import KnowledgeCategory, KnowledgeCollection, KnowledgePage, now
from .errors import KnowledgeConflict, KnowledgeError, KnowledgeNotFound
from .rag_sync import remove_page_shadows
from .serializers import normalize_name

PLAN_ACTION = "apply_plan"
MAX_OPERATIONS = 80


def _str_list(value) -> list[str]:
    if not isinstance(value, list):
        return []
    out: list[str] = []
    for item in value:
        text = str(item or "").strip()
        if text and text not in out:
            out.append(text)
    return out


def _apply_page_meta_in_plan(page: KnowledgePage, category_id: str) -> None:
    page.category_id = category_id
    page.updated_at = now()


def run_plan(db: Session, owner_key: str, operations: list, *, execute: bool) -> dict:
    if not isinstance(operations, list) or not operations:
        raise KnowledgeError("方案不能为空")
    if len(operations) > MAX_OPERATIONS:
        raise KnowledgeError(f"单份方案最多 {MAX_OPERATIONS} 个操作")

    cat_rows = db.execute(
        select(KnowledgeCategory).where(KnowledgeCategory.owner_key == owner_key)
    ).scalars().all()
    page_rows = db.execute(
        select(KnowledgePage).where(KnowledgePage.owner_key == owner_key)
    ).scalars().all()
    coll_rows = db.execute(
        select(KnowledgeCollection).where(KnowledgeCollection.owner_key == owner_key)
    ).scalars().all()

    cats = {
        c.id: {
            "id": c.id, "name": c.name, "normalized_name": c.normalized_name,
            "parent_id": c.parent_id, "status": c.status, "row": c,
        }
        for c in cat_rows
    }
    pages = {
        p.id: {
            "id": p.id, "title": p.title, "category_id": p.category_id,
            "status": p.status, "row": p,
            "current_published_version_id": p.current_published_version_id,
        }
        for p in page_rows
    }
    collections = {
        c.id: {"id": c.id, "title": c.title, "status": c.status, "row": c}
        for c in coll_rows
    }
    key_to_id: dict[str, str] = {}
    created_categories: list[dict] = []
    details: list[str] = []
    counts = {
        "create_category": 0, "assign_pages": 0, "merge_category": 0,
        "delete_category": 0, "archive_collection": 0,
        "archive_page": 0, "restore_page": 0,
    }
    restored_page_ids: list[str] = []

    def name_of(cat_id: str | None) -> str:
        return cats[cat_id]["name"] if cat_id and cat_id in cats else ""

    def path_of(cat_id: str) -> str:
        cat = cats.get(cat_id)
        if cat is None:
            return "未知分类"
        parent = cats.get(cat["parent_id"]) if cat["parent_id"] else None
        return f"{parent['name']} / {cat['name']}" if parent else cat["name"]

    def resolve_cat(op: dict, id_key: str, key_key: str) -> str:
        ref_key = str(op.get(key_key) or "").strip()
        ref_id = str(op.get(id_key) or "").strip()
        if ref_key:
            if ref_key not in key_to_id:
                raise KnowledgeError(f"方案引用了未知的分类 key：{ref_key}")
            ref_id = key_to_id[ref_key]
        if not ref_id or ref_id not in cats:
            raise KnowledgeNotFound("分类不存在")
        if cats[ref_id]["status"] != "active":
            raise KnowledgeError(f"分类已归档：{cats[ref_id]['name']}")
        return ref_id

    def ensure_unique_sibling(parent_id: str | None, name: str, exclude_id: str | None = None) -> None:
        norm = normalize_name(name)
        for cat in cats.values():
            if cat["status"] != "active" or cat["parent_id"] != parent_id:
                continue
            if exclude_id and cat["id"] == exclude_id:
                continue
            if cat["normalized_name"] == norm:
                raise KnowledgeConflict(f"同级分类下已存在同名分类「{name}」")

    for index, op in enumerate(operations, 1):
        if not isinstance(op, dict):
            raise KnowledgeError(f"第 {index} 个操作必须是对象")
        op_type = str(op.get("type") or op.get("op") or "").strip()

        if op_type == "create_category":
            name = str(op.get("name") or "").strip()[:80]
            if not name:
                raise KnowledgeError("新建分类缺少名称")
            key = str(op.get("key") or "").strip()[:64]
            if key and key in key_to_id:
                raise KnowledgeError(f"分类 key 重复：{key}")
            parent_id: str | None = None
            parent_key = str(op.get("parent_key") or "").strip()
            raw_parent = str(op.get("parent_id") or "").strip()
            if parent_key:
                if parent_key not in key_to_id:
                    raise KnowledgeError(f"方案引用了未知的上级分类 key：{parent_key}")
                parent_id = key_to_id[parent_key]
            elif raw_parent:
                parent_id = raw_parent
            if parent_id is not None:
                if parent_id not in cats:
                    raise KnowledgeNotFound("上级分类不存在")
                parent = cats[parent_id]
                if parent["status"] != "active":
                    raise KnowledgeError("上级分类已归档")
                if parent["parent_id"] is not None:
                    raise KnowledgeError("分类最多 2 层，不能在二级分类下继续新建")
            ensure_unique_sibling(parent_id, name)
            new_id = str(uuid4())
            row = None
            if execute:
                row = KnowledgeCategory(
                    id=new_id,
                    owner_key=owner_key,
                    parent_id=parent_id,
                    name=name,
                    normalized_name=normalize_name(name),
                    description=str(op.get("description") or "").strip(),
                    aliases=[str(a).strip() for a in (op.get("aliases") or []) if str(a).strip()],
                    sort_order=int(op.get("sort_order") or 0),
                    status="active",
                    created_by="agent",
                    created_at=now(),
                    updated_at=now(),
                )
                db.add(row)
            cats[new_id] = {
                "id": new_id, "name": name, "normalized_name": normalize_name(name),
                "parent_id": parent_id, "status": "active", "row": row,
            }
            ref_key = key or f"__auto_{index}"
            key_to_id[ref_key] = new_id
            created_categories.append(
                {"key": ref_key, "id": new_id, "name": name, "parent_id": parent_id}
            )
            counts["create_category"] += 1
            details.append(
                f"新建分类「{name}」" + (f"（上级：{name_of(parent_id)}）" if parent_id else "（一级分类）")
            )

        elif op_type == "assign_pages":
            page_ids = _str_list(op.get("page_ids"))
            single = str(op.get("page_id") or "").strip()
            if single and single not in page_ids:
                page_ids.append(single)
            if not page_ids:
                raise KnowledgeError("assign_pages 缺少 page_ids")
            category_id = resolve_cat(op, "category_id", "category_key")
            titles: list[str] = []
            for page_id in page_ids:
                if page_id not in pages:
                    raise KnowledgeNotFound(f"知识页不存在：{page_id}")
                pages[page_id]["category_id"] = category_id
                titles.append(pages[page_id]["title"])
                if execute:
                    _apply_page_meta_in_plan(pages[page_id]["row"], category_id)
                counts["assign_pages"] += 1
            label = path_of(category_id)
            if len(titles) <= 4:
                details.append(f"归入「{label}」：" + "、".join(f"《{t}》" for t in titles))
            else:
                details.append(
                    f"归入「{label}」：共 {len(titles)} 篇（" + "、".join(titles[:4]) + " 等）"
                )

        elif op_type == "merge_category":
            source_id = resolve_cat(op, "category_id", "category_key")
            target_id = resolve_cat(op, "target_id", "target_key")
            if source_id == target_id:
                raise KnowledgeError("不能把分类合并到自身")
            children = [
                cat for cat in cats.values()
                if cat["status"] == "active" and cat["parent_id"] == source_id
            ]
            if children and cats[target_id]["parent_id"] is not None:
                raise KnowledgeError("源分类下还有子分类，无法合并到二级分类")
            for child in children:
                for cat in cats.values():
                    if (
                        cat["status"] == "active"
                        and cat["parent_id"] == target_id
                        and cat["normalized_name"] == child["normalized_name"]
                        and cat["id"] != child["id"]
                    ):
                        raise KnowledgeConflict(f"目标分类下已存在子分类「{cat['name']}」")
            moved_pages = 0
            for page in pages.values():
                if page["category_id"] == source_id:
                    page["category_id"] = target_id
                    moved_pages += 1
                    if execute:
                        _apply_page_meta_in_plan(page["row"], target_id)
            for child in children:
                child["parent_id"] = target_id
                if execute:
                    child["row"].parent_id = target_id
                    child["row"].updated_at = now()
            source_name = cats[source_id]["name"]
            target_name = cats[target_id]["name"]
            cats[source_id]["status"] = "archived"
            if execute:
                cats[source_id]["row"].status = "archived"
                cats[source_id]["row"].updated_at = now()
            counts["merge_category"] += 1
            details.append(
                f"合并分类「{source_name}」→「{target_name}」（迁移 {moved_pages} 篇页面、{len(children)} 个子分类）"
            )

        elif op_type == "delete_category":
            category_id = resolve_cat(op, "category_id", "category_key")
            cat_name = cats[category_id]["name"]
            page_count = sum(1 for page in pages.values() if page["category_id"] == category_id)
            child_count = sum(
                1 for cat in cats.values()
                if cat["status"] == "active" and cat["parent_id"] == category_id
            )
            if page_count or child_count:
                raise KnowledgeConflict(
                    f"分类「{cat_name}」下仍有 {page_count} 篇页面或 {child_count} 个子分类，请先在方案中迁移或合并"
                )
            if execute and cats[category_id]["row"] is not None:
                row = cats[category_id]["row"]
                if inspect(row).pending:
                    db.expunge(row)
                else:
                    db.delete(row)
            cats.pop(category_id, None)
            counts["delete_category"] += 1
            details.append(f"删除分类「{cat_name}」")

        elif op_type == "archive_collection":
            collection_id = str(op.get("collection_id") or "").strip()
            if not collection_id or collection_id not in collections:
                raise KnowledgeNotFound("专题集不存在")
            coll = collections[collection_id]
            if coll["status"] != "active":
                raise KnowledgeError("专题集已归档")
            coll["status"] = "archived"
            if execute:
                coll["row"].status = "archived"
                coll["row"].updated_at = now()
            counts["archive_collection"] += 1
            details.append(f"归档专题集「{coll['title']}」")

        elif op_type == "archive_page":
            page_id = str(op.get("page_id") or "").strip()
            if not page_id or page_id not in pages:
                raise KnowledgeNotFound("知识页不存在")
            page = pages[page_id]
            if page["status"] == PageStatus.ARCHIVED.value:
                raise KnowledgeError(f"知识页「{page['title']}」已归档")
            page["status"] = PageStatus.ARCHIVED.value
            if execute:
                row = page["row"]
                row.status = PageStatus.ARCHIVED.value
                row.archived_at = now()
                row.updated_at = now()
                remove_page_shadows(db, row)
            counts["archive_page"] += 1
            details.append(f"归档知识页《{page['title']}》")

        elif op_type == "restore_page":
            page_id = str(op.get("page_id") or "").strip()
            if not page_id or page_id not in pages:
                raise KnowledgeNotFound("知识页不存在")
            page = pages[page_id]
            if page["status"] != PageStatus.ARCHIVED.value:
                raise KnowledgeError(f"知识页「{page['title']}」未归档")
            new_status = (
                PageStatus.PUBLISHED.value
                if page["current_published_version_id"]
                else PageStatus.DRAFT.value
            )
            page["status"] = new_status
            if execute:
                row = page["row"]
                row.status = new_status
                row.archived_at = None
                row.updated_at = now()
                restored_page_ids.append(page_id)
            counts["restore_page"] += 1
            details.append(f"恢复知识页《{page['title']}》")

        else:
            raise KnowledgeError(f"不支持的方案操作：{op_type or '未指定 type'}")

    parts: list[str] = []
    labels = {
        "create_category": "新建 {n} 个分类",
        "assign_pages": "归类 {n} 篇页面",
        "merge_category": "合并 {n} 个分类",
        "delete_category": "删除 {n} 个分类",
        "archive_collection": "归档 {n} 个专题集",
        "archive_page": "归档 {n} 篇页面",
        "restore_page": "恢复 {n} 篇页面",
    }
    for key, template in labels.items():
        if counts[key]:
            parts.append(template.format(n=counts[key]))
    summary = "知识库调整方案：" + "，".join(parts) if parts else "知识库调整方案"

    return {
        "summary": summary,
        "details": details,
        "counts": counts,
        "created_categories": created_categories,
        "restored_page_ids": restored_page_ids,
    }
