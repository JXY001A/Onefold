"""memory_search 工具：按需检索长期记忆，补会话快照的盲区。"""

import asyncio
from typing import Protocol

from app.services.memory.memory_query import MAX_ITEMS, search_memory
from app.services.memory.memory_scope import memory_enabled_for

MEMORY_TOOL = "memory_search"
MAX_TEXT_CHARS = 4000


class MemoryScope(Protocol):
    owner_key: str


MEMORY_SPEC = {
    "type": "function",
    "function": {
        "name": MEMORY_TOOL,
        "description": "只读检索用户长期记忆。自动注入的记忆是会话快照，可能不是最新；"
        "需要补充、核实或确认时使用。长期记忆的新增/更新由平台后台根据用户陈述自动提取，"
        "不需要也不能通过本工具写入；query 留空可读取高分记忆概览。",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "关键词，可选"},
                "kind": {
                    "type": "string",
                    "enum": ["all", "card", "note"],
                    "description": "card=结构化事实，note=背景笔记，默认 all",
                },
                "category": {
                    "type": "string",
                    "description": "中文类目，如 偏好/项目/约束；可选",
                },
                "limit": {
                    "type": "integer",
                    "description": f"返回条数，1~{MAX_ITEMS}，默认 5",
                    "minimum": 1,
                    "maximum": MAX_ITEMS,
                },
            },
        },
    },
}


def _int_or_none(value: object) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _render(item: dict) -> str:
    label = "卡片" if item["kind"] == "card" else "笔记"
    line = f"- [{label}·{item['category']}] {item['text']}"
    if item["kind"] == "card":
        line += f"（置信度 {item['confidence']:.2f}，提及 {item['mention_count']} 次）"
    elif item.get("updated_at"):
        line += f"（更新于 {item['updated_at'][:10]}）"
    return line


async def run_search_memory(
    args: dict, scope: MemoryScope | None
) -> tuple[str, str, bool, str | None, dict | None]:
    if scope is None or not scope.owner_key:
        return "当前没有可检索的记忆。", "缺少身份", False, "memory_scope_missing", None
    if not await asyncio.to_thread(memory_enabled_for, scope.owner_key):
        return "记忆功能已关闭。", "记忆已关闭", True, None, None

    query = str(args.get("query") or "").strip() or None
    kind = str(args.get("kind") or "all").lower()
    if kind not in ("all", "card", "note"):
        kind = "all"
    category = str(args.get("category") or "").strip() or None
    limit = max(1, min(_int_or_none(args.get("limit")) or 5, MAX_ITEMS))
    try:
        items = await asyncio.to_thread(
            search_memory,
            scope.owner_key,
            query=query,
            kind=kind,
            category=category,
            limit=limit,
        )
    except Exception:
        return "记忆检索失败，请基于已有信息作答。", "检索记忆失败", False, "memory_failed", None

    if not items:
        return "没有找到相关记忆。", "没有找到记忆", True, None, None
    text = "[记忆检索结果]\n" + "\n".join(_render(item) for item in items)
    if len(text) > MAX_TEXT_CHARS:
        text = text[:MAX_TEXT_CHARS] + "\n…（记忆结果已截断）"
    return text, f"找到 {len(items)} 条记忆", True, None, None
