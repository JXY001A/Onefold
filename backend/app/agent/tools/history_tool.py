"""conversation_history 工具：按轮次或关键词回查当前会话原文。"""

import asyncio
from typing import Protocol

from app.services.history.history_query import MAX_QUERY_CHARS, MAX_TURNS, read_history

HISTORY_TOOL = "conversation_history"
MAX_TOTAL_CHARS = 8000


class HistoryScope(Protocol):
    owner_key: str
    conversation_id: str | None


HISTORY_SPEC = {
    "type": "function",
    "function": {
        "name": HISTORY_TOOL,
        "description": "回查当前会话较早轮次的原始内容。历史被压缩成摘要后，"
        "需要原话、细节或具体工具结论时使用；最近轮次已在上下文里，不要重复读取。",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {
                    "type": "string",
                    "description": f"关键词，最多 {MAX_QUERY_CHARS} 字；与轮次范围至少给一个",
                },
                "from_turn": {"type": "integer", "description": "起始轮次，1 起"},
                "to_turn": {"type": "integer", "description": "结束轮次"},
                "limit": {
                    "type": "integer",
                    "description": f"最多返回轮数，1~{MAX_TURNS}，默认 3",
                    "minimum": 1,
                    "maximum": MAX_TURNS,
                },
            },
        },
    },
}


def _int_or_none(value: object) -> int | None:
    if value is None or value == "":
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _render(turn: dict) -> str:
    head = f"[第 {turn['turn_no']} 轮]"
    if turn.get("started_at"):
        head += f" · {turn['started_at']}"
    lines = [head]
    if turn.get("user"):
        lines.append(f"用户：{turn['user']}")
    if turn.get("assistant"):
        lines.append(f"助手：{turn['assistant']}")
    if turn.get("tools"):
        lines.append("工具调用：\n" + "\n".join(turn["tools"]))
    if turn.get("summary"):
        lines.append(f"[原文缺失，回退摘要]\n{turn['summary']}")
    return "\n".join(lines)


async def run_read_history(
    args: dict, scope: HistoryScope | None
) -> tuple[str, str, bool, str | None, dict | None]:
    if scope is None or not scope.owner_key or not scope.conversation_id:
        return "当前没有可回查的会话。", "缺少会话", False, "history_scope_missing", None

    query = str(args.get("query") or "").strip()[:MAX_QUERY_CHARS] or None
    from_turn = _int_or_none(args.get("from_turn"))
    to_turn = _int_or_none(args.get("to_turn"))
    if not query and from_turn is None and to_turn is None:
        return "请提供关键词或轮次范围。", "缺少查询条件", False, "history_args_empty", None

    limit = max(1, min(_int_or_none(args.get("limit")) or 3, MAX_TURNS))
    try:
        turns, note = await asyncio.to_thread(
            read_history,
            scope.owner_key,
            scope.conversation_id,
            query=query,
            from_turn=from_turn,
            to_turn=to_turn,
            limit=limit,
        )
    except Exception:
        return "读取历史失败，请基于已有信息作答。", "读取历史失败", False, "history_failed", None

    if not turns:
        return note, note, True, None, None
    text = "\n\n".join(_render(turn) for turn in turns)
    if len(text) > MAX_TOTAL_CHARS:
        text = text[:MAX_TOTAL_CHARS] + "\n…（历史结果已截断）"
    return text, note, True, None, None
