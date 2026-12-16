"""管理员公共知识库 Agent 工具：列出、读取、发布、下架与公共元信息维护。

所有工具都要求 KNOWLEDGE_PUBLIC_MANAGE 能力，由注册表隐藏 + 执行层策略双重校验；
高风险发布/下架只创建统一确认卡片，管理员确认后才执行。
"""

from __future__ import annotations

import asyncio

from sqlalchemy import select

from app.capabilities import Capability
from app.db import SessionLocal
from app.knowledge_status import PageStatus
from app.models import KnowledgePage, KnowledgeTag
from app.services.documents.knowledge_access import PUBLIC_OWNER_KEY
from app.services.knowledge import actions as action_service
from app.services.knowledge import extract, publication, store, taxonomy
from app.services.knowledge.serializers import serialize_category
from app.services.knowledge.bundles import bundle_text
from app.services.knowledge.errors import KnowledgeError, KnowledgeNotFound
from ..policy import access_from_scope, ensure_public_manage
from .tool_context import ToolScope

LIST_PUBLIC_KNOWLEDGE_PAGES = "list_public_knowledge_pages"
READ_PUBLIC_KNOWLEDGE_PAGE = "read_public_knowledge_page"
PUBLISH_PUBLIC_KNOWLEDGE_PAGE = "publish_public_knowledge_page"
UNPUBLISH_PUBLIC_KNOWLEDGE_PAGE = "unpublish_public_knowledge_page"
UPDATE_PUBLIC_KNOWLEDGE_PAGE_META = "update_public_knowledge_page_meta"
MANAGE_PUBLIC_KNOWLEDGE_TAXONOMY = "manage_public_knowledge_taxonomy"

_LIST_SPEC = {
    "type": "function",
    "function": {
        "name": LIST_PUBLIC_KNOWLEDGE_PAGES,
        "description": "管理员列出现有公共知识页（只读，仅管理员可用）。支持关键词与分页。",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "按标题/摘要/正文关键词搜索，可空"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 100, "description": "返回条数，默认 30"},
                "offset": {"type": "integer", "minimum": 0, "description": "分页偏移，默认 0"},
            },
        },
    },
}

_READ_SPEC = {
    "type": "function",
    "function": {
        "name": READ_PUBLIC_KNOWLEDGE_PAGE,
        "description": "读取指定公共知识页当前已发布版本的元信息与正文（只读，仅管理员可用）。",
        "parameters": {
            "type": "object",
            "properties": {
                "page_id": {"type": "string", "description": "公共知识页 ID"},
            },
            "required": ["page_id"],
        },
    },
}

_PUBLISH_SPEC = {
    "type": "function",
    "function": {
        "name": PUBLISH_PUBLIC_KNOWLEDGE_PAGE,
        "description": "管理员把已发布的个人知识页当前发布版本发布到公共知识库，生成只读公共快照；"
        "高风险操作，只创建待确认卡片，等待管理员确认后才执行。",
        "parameters": {
            "type": "object",
            "properties": {
                "source_page_id": {"type": "string", "description": "来源个人知识页 ID"},
            },
            "required": ["source_page_id"],
        },
    },
}

_UNPUBLISH_SPEC = {
    "type": "function",
    "function": {
        "name": UNPUBLISH_PUBLIC_KNOWLEDGE_PAGE,
        "description": "管理员从公共知识库下架某个公共知识页副本（个人页面不受影响）；"
        "高风险操作，只创建待确认卡片，等待管理员确认后才执行。",
        "parameters": {
            "type": "object",
            "properties": {
                "public_page_id": {"type": "string", "description": "公共知识页 ID"},
            },
            "required": ["public_page_id"],
        },
    },
}

_UPDATE_META_SPEC = {
    "type": "function",
    "function": {
        "name": UPDATE_PUBLIC_KNOWLEDGE_PAGE_META,
        "description": "管理员直接更新公共知识页的公共分类、标签、展示标题或摘要（不修改公共页正文，仅管理员可用）。",
        "parameters": {
            "type": "object",
            "properties": {
                "public_page_id": {"type": "string", "description": "公共知识页 ID"},
                "title": {"type": "string"},
                "summary": {"type": "string"},
                "category_id": {"type": ["string", "null"], "description": "公共分类 ID；null 表示移出分类"},
                "tags": {"type": "array", "items": {"type": "string"}, "description": "替换公共页标签"},
            },
            "required": ["public_page_id"],
        },
    },
}

_TAXONOMY_SPEC = {
    "type": "function",
    "function": {
        "name": MANAGE_PUBLIC_KNOWLEDGE_TAXONOMY,
        "description": "管理员查看或管理公共知识库的分类与标签（仅管理员可用）。",
        "parameters": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["overview", "create_category", "update_category"]},
                "category_id": {"type": "string"},
                "name": {"type": "string"},
                "description": {"type": "string"},
                "aliases": {"type": "array", "items": {"type": "string"}},
                "sort_order": {"type": "integer"},
            },
            "required": ["action"],
        },
    },
}

SPECS = (_LIST_SPEC, _READ_SPEC, _PUBLISH_SPEC, _UNPUBLISH_SPEC, _UPDATE_META_SPEC, _TAXONOMY_SPEC)


def _admin_id(owner_key: str) -> str:
    return owner_key.split(":", 1)[-1]


def _confirmation(action, details: list[str]) -> dict:
    return {
        "kind": "knowledge_confirmation",
        "action_id": action.id,
        "action_type": action.action_type,
        "summary": action.summary,
        "details": details,
        "status": action.status,
        "confirm_label": "确认执行公共知识库操作",
        "result": {},
        "error": None,
    }


def _error_text(exc: Exception) -> tuple[str, str, bool, str, None]:
    return f"公共知识库操作失败：{exc}", "公共知识库操作失败", False, str(exc), None


def _list_sync(scope: ToolScope, args: dict):
    access = access_from_scope(scope)
    ensure_public_manage(access)
    try:
        limit = max(1, min(int(args.get("limit") or 30), 100))
    except (TypeError, ValueError):
        limit = 30
    try:
        offset = max(0, int(args.get("offset") or 0))
    except (TypeError, ValueError):
        offset = 0
    with SessionLocal() as db:
        items, total = store.list_pages(
            db,
            PUBLIC_OWNER_KEY,
            status=PageStatus.PUBLISHED.value,
            q=args.get("query") or None,
            limit=limit,
            offset=offset,
        )
    return items, total


def _read_sync(scope: ToolScope, page_id: str) -> dict:
    access = access_from_scope(scope)
    ensure_public_manage(access)
    with SessionLocal() as db:
        page = store.get_page(db, PUBLIC_OWNER_KEY, page_id)
        if page.status != PageStatus.PUBLISHED.value or not page.current_published_version_id:
            raise KnowledgeNotFound("公共知识页不存在或已下架")
        version = store.get_version(db, PUBLIC_OWNER_KEY, page_id, page.current_published_version_id)
        content = version.markdown_content or ""
        if version.content_type == "html" and version.bundle_id and version.html_entry_path:
            html = bundle_text(db, version.bundle_id, version.html_entry_path)
            blocks = extract.html_blocks(html)
            content = "\n\n".join(
                (f"## {b.heading_path}\n" if b.heading_path else "") + b.text for b in blocks
            )
        info = store.serialize_page(db, page)
        return {
            "page_id": page.id,
            "title": page.title,
            "summary": page.summary,
            "format": version.content_type,
            "category_path": info["category_path"],
            "tags": info["tags"],
            "version_id": version.id,
            "version_no": version.version_no,
            "source_page_id": page.source_page_id,
            "source_version_id": page.source_version_id,
            "content": content[:14000],
            "content_truncated": len(content) > 14000,
        }


async def run_list_public_knowledge_pages(args: dict, scope: ToolScope | None):
    try:
        items, total = await asyncio.to_thread(_list_sync, scope, args)
    except Exception as exc:  # noqa: BLE001
        return _error_text(exc)
    if not items:
        return "公共知识库还没有公共知识页。", "没有公共知识页", True, None, {
            "kind": "public_knowledge_page_search",
            "items": [],
            "total": 0,
        }
    lines = [f"公共知识页共 {total} 篇（显示 {len(items)} 篇）："]
    for item in items:
        lines.append(
            f"- {item['title']}（page_id={item['id']} · {item['format']} · v{item['version_no']} · "
            f"分类={item['category_path'] or '未分类'}"
            f"{' · 来源页=' + item['source_page_id'] if item.get('source_page_id') else ''}）"
        )
    data = {"kind": "public_knowledge_page_search", "items": items, "total": total}
    return "\n".join(lines), f"找到 {total} 篇公共知识页", True, None, data


async def run_read_public_knowledge_page(args: dict, scope: ToolScope | None):
    try:
        data = await asyncio.to_thread(
            _read_sync, scope, str(args.get("page_id") or "").strip()
        )
    except Exception as exc:  # noqa: BLE001
        return _error_text(exc)
    lines = [
        f"【公共知识页】{data['title']}（page_id={data['page_id']} · v{data['version_no']}）",
        f"分类：{data['category_path'] or '未分类'}；标签：{', '.join(data['tags']) or '无'}",
        "（公共知识页为只读快照，不能修改正文；需要更新请由管理员从来源页重新发布）",
        "",
        data["content"],
    ]
    return "\n".join(lines), f"读取公共知识页《{data['title']}》", True, None, data


async def run_publish_public_knowledge_page(args: dict, scope: ToolScope | None):
    try:
        access = access_from_scope(scope)
        ensure_public_manage(access)
        source_id = str(args.get("source_page_id") or "").strip()
        if not source_id:
            raise KnowledgeError("source_page_id 不能为空")
        with SessionLocal() as db:
            source = db.get(KnowledgePage, source_id)
            if source is None:
                raise KnowledgeNotFound("来源知识页不存在")
            title = source.title
            action = action_service.request_action(
                db,
                access.owner_key,
                action_type="publish_public_page",
                payload={"source_page_id": source_id},
                summary=f"将《{title}》当前已发布版本发布到公共知识库",
                conversation_id=scope.conversation_id,
                run_id=scope.run_id,
            )
            data = _confirmation(
                action,
                [
                    f"来源知识页：{title}（{source_id}）",
                    "将生成公共只读快照并进入公共知识库检索",
                    "个人知识页及其后续修改不受影响",
                ],
            )
        return (
            "已生成公共发布确认卡片，请管理员确认后执行；确认前不会发布。",
            "等待确认发布公共知识页",
            True,
            None,
            data,
        )
    except Exception as exc:  # noqa: BLE001
        return _error_text(exc)


async def run_unpublish_public_knowledge_page(args: dict, scope: ToolScope | None):
    try:
        access = access_from_scope(scope)
        ensure_public_manage(access)
        public_id = str(args.get("public_page_id") or "").strip()
        if not public_id:
            raise KnowledgeError("public_page_id 不能为空")
        with SessionLocal() as db:
            action = action_service.request_action(
                db,
                access.owner_key,
                action_type="unpublish_public_page",
                payload={"public_page_id": public_id},
                summary=f"从公共知识库下架公共知识页（{public_id}）",
                conversation_id=scope.conversation_id,
                run_id=scope.run_id,
            )
            data = _confirmation(
                action,
                [
                    "公共副本将立即退出公共列表与检索",
                    "个人来源页与历史版本保留",
                ],
            )
        return (
            "已生成公共下架确认卡片，请管理员确认后执行；确认前不会下架。",
            "等待确认下架公共知识页",
            True,
            None,
            data,
        )
    except Exception as exc:  # noqa: BLE001
        return _error_text(exc)


async def run_update_public_knowledge_page_meta(args: dict, scope: ToolScope | None):
    try:
        access = access_from_scope(scope)
        ensure_public_manage(access)
        public_id = str(args.get("public_page_id") or "").strip()
        if not public_id:
            raise KnowledgeError("public_page_id 不能为空")
        changes: dict = {}
        for key in ("title", "summary", "category_id", "tags"):
            if key in args:
                changes[key] = args[key]
        if not changes:
            raise KnowledgeError("没有提供要修改的字段")

        def _sync():
            with SessionLocal() as db:
                page = publication.update_public_page_meta(
                    db, _admin_id(access.owner_key), public_id, **changes
                )
                return store.serialize_page(db, page)

        info = await asyncio.to_thread(_sync)
        data = {"kind": "public_knowledge_page_meta_updated", "page": info}
        return (
            f"已更新公共知识页《{info['title']}》的公共元信息。",
            "已更新公共知识页信息",
            True,
            None,
            data,
        )
    except Exception as exc:  # noqa: BLE001
        return _error_text(exc)


def _taxonomy_sync(scope: ToolScope, args: dict) -> dict:
    access = access_from_scope(scope)
    ensure_public_manage(access)
    action = str(args.get("action") or "").strip()
    with SessionLocal() as db:
        if action == "overview":
            categories = taxonomy.list_categories(db, PUBLIC_OWNER_KEY, include_archived=True)
            collections = taxonomy.list_collections(db, PUBLIC_OWNER_KEY)
            tags = db.execute(
                select(KnowledgeTag)
                .where(KnowledgeTag.owner_key == PUBLIC_OWNER_KEY)
                .order_by(KnowledgeTag.name)
            ).scalars().all()
            return {
                "kind": "public_knowledge_taxonomy",
                "categories": categories,
                "collections": collections,
                "tags": [{"id": t.id, "name": t.name} for t in tags],
            }
        if action == "create_category":
            name = str(args.get("name") or "").strip()[:80]
            if not name:
                raise KnowledgeError("分类名称不能为空")
            cat = taxonomy.create_category(
                db,
                PUBLIC_OWNER_KEY,
                name=name,
                parent_id=args.get("parent_id") or None,
                description=str(args.get("description") or ""),
                aliases=args.get("aliases") if isinstance(args.get("aliases"), list) else [],
                created_by="admin",
                sort_order=int(args.get("sort_order") or 0),
            )
            return {"kind": "public_knowledge_taxonomy_updated", "category": serialize_category(cat)}
        if action == "update_category":
            changes = {}
            for key in ("name", "description", "aliases", "sort_order", "status"):
                if key in args and args[key] is not None:
                    changes[key] = args[key]
            if not changes:
                raise KnowledgeError("没有提供要修改的分类字段")
            cat = taxonomy.update_category(
                db, PUBLIC_OWNER_KEY, str(args.get("category_id") or ""), **changes
            )
            return {"kind": "public_knowledge_taxonomy_updated", "category": serialize_category(cat)}
        raise KnowledgeError("不支持的操作，仅支持 overview/create_category/update_category")


async def run_manage_public_knowledge_taxonomy(args: dict, scope: ToolScope | None):
    try:
        data = await asyncio.to_thread(_taxonomy_sync, scope, args)
    except Exception as exc:  # noqa: BLE001
        return _error_text(exc)
    return "公共知识库分类/标签信息已返回。", "公共知识库结构", True, None, data
