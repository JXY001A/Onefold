"""知识库结构与生命周期管理工具。

普通修改（概览、分类改名、专题集增删成员等）直接生效；
所有结构性高风险动作统一通过 submit_plan 提交一份操作计划，只生成一张确认卡片，
用户可确认执行、取消，或填写修改意见让 Agent 重新规划。
"""

from __future__ import annotations

import asyncio

from sqlalchemy import select

from app.db import SessionLocal
from app.models import KnowledgeCollection, KnowledgePage, KnowledgeTag
from app.services.knowledge import actions as action_service
from app.services.knowledge import taxonomy
from app.services.knowledge.errors import KnowledgeError, KnowledgeNotFound
from app.services.knowledge.serializers import serialize_category
from .tool_context import ToolScope

MANAGE_KNOWLEDGE_TAXONOMY = "manage_knowledge_taxonomy"

_OPERATION_HELP = (
    "operations 数组元素按顺序执行，支持："
    '{"type":"create_category","key":"临时引用名","name":"分类名","parent_id":"已有一级分类ID或省略","parent_key":"方案内新建的上级key","description":"...","aliases":[],"sort_order":0}；'
    '{"type":"assign_pages","page_ids":["页面ID"],"category_id":"已有分类ID","category_key":"方案内新建分类key"}；'
    '{"type":"merge_category","category_id":"源分类ID或category_key","target_id":"目标分类ID或target_key"}；'
    '{"type":"delete_category","category_id":"空分类ID或category_key"}；'
    '{"type":"archive_collection","collection_id":"..."}；'
    '{"type":"archive_page","page_id":"..."}；'
    '{"type":"restore_page","page_id":"..."}。'
    "多步调整必须按「先 create_category → 再 assign_pages → 再 merge/delete → 最后归档/恢复」顺序放进同一份 operations；"
    "新建分类若后续要被引用必须设置唯一 key；不要分多次调用生成多张确认卡片。"
)

_SPEC = {
    "type": "function",
    "function": {
        "name": MANAGE_KNOWLEDGE_TAXONOMY,
        "description": "管理个人知识库的结构与页面生命周期。先用 action=overview 查看分类树、专题集、标签和页面归属。"
        "分类改名、专题集与成员维护直接生效；"
        "新建分类/批量归类/合并或删除分类/归档恢复页面必须用 action=submit_plan 一次性提交完整 operations 计划，"
        "只生成一张待确认卡片，用户确认后原子执行。用户可在卡片中填写修改意见让模型重新规划。"
        "分类最多 2 层，克制细分，不要自动创建分类，先向用户说明方案。",
        "parameters": {
            "type": "object",
            "properties": {
                "action": {
                    "type": "string",
                    "enum": [
                        "overview",
                        "update_category",
                        "create_collection",
                        "update_collection",
                        "add_page_to_collection",
                        "remove_page_from_collection",
                        "submit_plan",
                    ],
                    "description": "管理动作；结构性/高风险调整统一用 submit_plan",
                },
                "category_id": {"type": "string", "description": "分类 ID（update_category）"},
                "name": {"type": "string", "description": "分类名称（update_category）"},
                "description": {"type": "string", "description": "分类描述（update_category）"},
                "aliases": {"type": "array", "items": {"type": "string"}, "description": "分类别名（update_category）"},
                "sort_order": {"type": "integer", "description": "排序值（update_category）"},
                "collection_id": {"type": "string", "description": "专题集 ID（update/成员增删）"},
                "collection_title": {"type": "string", "description": "专题集名称（create/update）"},
                "collection_description": {"type": "string", "description": "专题集描述（create/update）"},
                "page_id": {"type": "string", "description": "知识页 ID（专题集成员增删）"},
                "operations": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 80,
                    "description": _OPERATION_HELP,
                    "items": {
                        "type": "object",
                        "properties": {
                            "type": {"type": "string", "enum": [
                                "create_category", "assign_pages", "merge_category",
                                "delete_category", "archive_collection", "archive_page", "restore_page",
                            ]},
                            "key": {"type": "string", "description": "新建分类的临时引用 key"},
                            "name": {"type": "string"},
                            "parent_id": {"type": "string"},
                            "parent_key": {"type": "string"},
                            "description": {"type": "string"},
                            "aliases": {"type": "array", "items": {"type": "string"}},
                            "sort_order": {"type": "integer"},
                            "page_ids": {"type": "array", "items": {"type": "string"}},
                            "category_id": {"type": "string"},
                            "category_key": {"type": "string"},
                            "target_id": {"type": "string"},
                            "target_key": {"type": "string"},
                            "collection_id": {"type": "string"},
                            "page_id": {"type": "string"},
                        },
                        "required": ["type"],
                    },
                },
            },
            "required": ["action"],
        },
    },
}


SPECS = (_SPEC,)


def _require_user(scope: ToolScope | None) -> str:
    if scope is None or not scope.owner_key:
        raise PermissionError("知识库工具需要登录身份")
    if scope.owner_key.startswith("guest:"):
        raise PermissionError("游客不能使用个人知识库管理工具")
    return scope.owner_key


def _overview_sync(owner: str) -> dict:
    with SessionLocal() as db:
        categories = taxonomy.list_categories(db, owner, include_archived=True)
        collections = taxonomy.list_collections(db, owner)
        tags = db.execute(
            select(KnowledgeTag).where(KnowledgeTag.owner_key == owner).order_by(KnowledgeTag.name)
        ).scalars().all()
        return {
            "kind": "knowledge_taxonomy",
            "categories": categories,
            "collections": collections,
            "tags": [{"id": t.id, "name": t.name} for t in tags],
        }


def _confirmation(action, details: list[str]) -> dict:
    return {
        "kind": "knowledge_confirmation",
        "action_id": action.id,
        "action_type": action.action_type,
        "summary": action.summary,
        "details": details,
        "status": action.status,
        "confirm_label": "确认执行方案",
        "result": {},
        "error": None,
    }


def _manage_sync(scope: ToolScope, args: dict) -> dict:
    owner = _require_user(scope)
    action = str(args.get("action") or "").strip()
    if action == "overview":
        return _overview_sync(owner)
    with SessionLocal() as db:
        if action == "submit_plan":
            operations = args.get("operations")
            if not isinstance(operations, list):
                raise KnowledgeError("submit_plan 需要 operations 数组")
            record, result = action_service.request_plan(
                db,
                owner,
                operations=operations,
                conversation_id=scope.conversation_id,
                run_id=scope.run_id,
            )
            data = _confirmation(record, result["details"])
            # 保存详细清单到卡片数据，刷新历史后仍可看到每项变更
            data["plan_counts"] = result["counts"]  # type: ignore[assignment]
            return data

        if action == "update_category":
            category_id = str(args.get("category_id") or "")
            changes = {}
            if "name" in args and args.get("name") is not None:
                changes["name"] = str(args["name"]).strip()[:80]
            if "description" in args and args.get("description") is not None:
                changes["description"] = str(args["description"])
            if "aliases" in args and args.get("aliases") is not None:
                changes["aliases"] = [str(a).strip() for a in args["aliases"] if str(a).strip()]
            if "sort_order" in args and args.get("sort_order") is not None:
                changes["sort_order"] = int(args["sort_order"])
            if not changes:
                raise KnowledgeError("没有提供要修改的分类字段")
            cat = taxonomy.update_category(db, owner, category_id, **changes)
            return {
                "kind": "knowledge_taxonomy_updated",
                "action": action,
                "summary": f"已更新分类「{cat.name}」",
                "category": serialize_category(cat),
            }

        if action == "create_collection":
            title = str(args.get("collection_title") or "").strip()[:128]
            if not title:
                raise KnowledgeError("collection_title 不能为空")
            row = taxonomy.create_collection(
                db, owner, title=title, description=str(args.get("collection_description") or "")
            )
            return {
                "kind": "knowledge_taxonomy_updated",
                "action": action,
                "summary": f"已创建专题集「{row.title}」",
                "collection": {"id": row.id, "title": row.title, "description": row.description},
            }

        if action == "update_collection":
            collection_id = str(args.get("collection_id") or "")
            changes = {}
            if "collection_title" in args and args.get("collection_title") is not None:
                changes["title"] = str(args["collection_title"])
            if "collection_description" in args and args.get("collection_description") is not None:
                changes["description"] = str(args["collection_description"])
            if not changes:
                raise KnowledgeError("没有提供要修改的专题集字段")
            row = taxonomy.update_collection(db, owner, collection_id, **changes)
            return {
                "kind": "knowledge_taxonomy_updated",
                "action": action,
                "summary": f"已更新专题集「{row.title}」",
                "collection": {"id": row.id, "title": row.title, "description": row.description},
            }

        if action in ("add_page_to_collection", "remove_page_from_collection"):
            collection_id = str(args.get("collection_id") or "")
            page_id = str(args.get("page_id") or "")
            page = db.get(KnowledgePage, page_id)
            coll = db.get(KnowledgeCollection, collection_id)
            if page is None or page.owner_key != owner:
                raise KnowledgeNotFound("知识页不存在")
            if coll is None or coll.owner_key != owner:
                raise KnowledgeNotFound("专题集不存在")
            if action == "add_page_to_collection":
                taxonomy.add_page_to_collection(db, owner, collection_id, page_id)
                summary = f"已将《{page.title}》加入专题集「{coll.title}」"
            else:
                taxonomy.remove_page_from_collection(db, owner, collection_id, page_id)
                summary = f"已将《{page.title}》移出专题集「{coll.title}」"
            return {
                "kind": "knowledge_taxonomy_updated",
                "action": action,
                "summary": summary,
                "collection_id": collection_id,
                "page_id": page_id,
            }

        raise KnowledgeError(f"不支持的 action：{action}")


def _overview_text(data: dict) -> str:
    lines = ["个人知识库结构概览："]
    categories = data.get("categories") or []
    lines.append("分类（树形，最多 2 层）：")
    if not categories:
        lines.append("- （暂无分类）")

    def walk(nodes, depth=0):
        for node in nodes:
            lines.append(
                f"{'  ' * depth}- {node['name']}（category_id={node['id']} · 页面 {node.get('page_count', 0)}"
                f"{' · 已归档' if node.get('status') == 'archived' else ''}）"
                + (f"：{node.get('description')}" if node.get("description") else "")
            )
            walk(node.get("children") or [], depth + 1)

    walk(categories)
    collections = data.get("collections") or []
    lines.append("专题集：")
    if not collections:
        lines.append("- （暂无专题集）")
    for coll in collections:
        lines.append(f"- {coll['title']}（collection_id={coll['id']} · 页面 {coll.get('page_count', 0)}）")
    tags = data.get("tags") or []
    lines.append("标签：" + (("、".join(t["name"] for t in tags)) if tags else "（暂无标签）"))
    return "\n".join(lines)


async def run_manage_knowledge_taxonomy(args: dict, scope: ToolScope | None):
    try:
        data = await asyncio.to_thread(_manage_sync, scope, args)
    except Exception as exc:
        return f"知识库管理操作失败：{exc}", "知识库管理操作失败", False, str(exc), None
    kind = data.get("kind")
    if kind == "knowledge_taxonomy":
        return _overview_text(data), "查看知识库结构", True, None, data
    if kind == "knowledge_confirmation":
        text = (
            f"已提交知识库调整方案，等待用户确认：{data['summary']}。\n"
            f"{chr(10).join('- ' + d for d in data.get('details', []))}\n"
            "请在会话卡片中让用户点击「确认执行方案」；用户也可以填写修改意见让你重新规划。"
            "确认前不要声称已经执行，也不要重复提交同一方案。"
        )
        return text, f"待确认方案：{data['summary']}", True, None, data
    summary = data.get("summary") or "知识库操作已完成"
    return summary, summary, True, None, data
