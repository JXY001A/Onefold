"""上下文快照读模型：兼容旧 payload，合并 system 并修正泛标题。"""

import copy

from sqlalchemy import select

from ...models import Message, Run, ToolCall, Trace, as_utc
from ..history.history_summary import estimate_tokens

_TEXT_TYPES = {"user", "assistant", "current_query", "memory", "skill"}
_NOTE_TYPES = {"tool_notes", "trim_notice", "note", "conversation_summary"}
CATEGORY_ORDER = (
    "system", "tools", "user_messages", "assistant_messages", "tool_results",
    "rag", "skill", "memory", "conversation_summary", "status",
)
LABELS = {
    "system": "系统提示词",
    "tools": "工具定义",
    "user_messages": "用户消息",
    "assistant_messages": "助手消息",
    "tool_results": "工具结果",
    "rag": "RAG 片段",
    "skill": "技能注入",
    "memory": "记忆",
    "conversation_summary": "会话摘要",
    "status": "状态栏",
}


def _clip(text: str, limit: int = 80) -> str:
    value = " ".join((text or "").split())
    return value if len(value) <= limit else value[:limit] + "…"


def _title(item: dict) -> str:
    kind = str(item.get("type") or "")
    if kind == "tool_result":
        return str(item.get("title") or item.get("tool_name") or "工具结果")
    if kind in ("tool_notes", "trim_notice", "note"):
        return str(item.get("title") or "历史备注")
    if kind in _TEXT_TYPES:
        return _clip(str(item.get("preview") or item.get("content") or "")) or item.get("title") or kind
    if kind == "system":
        return "系统提示词"
    if kind == "status":
        return "Agent 状态栏"
    if kind in ("tool", "chunk"):
        return str(item.get("title") or kind)
    return _clip(str(item.get("preview") or "")) or str(item.get("title") or kind)


def _source_message(item: dict, db=None):
    source = item.get("source") or {}
    if db is None or source.get("type") != "message" or not source.get("message_id"):
        return None
    return db.get(Message, source["message_id"])


def _is_tool_call(item: dict, message=None) -> bool:
    if item.get("tool_call"):
        return True
    return bool(message and message.tool_calls_json)


def _restore_tool_result(item: dict, key: str, message) -> None:
    """旧快照工具结果标题是正文；用落库的 tool_name 还原成工具名。"""
    if key not in ("history", "tool_results"):
        return
    if item.get("type") not in ("tool", "tool_result"):
        return
    item["type"] = "tool_result"
    if item.get("tool_name"):
        item["title"] = item["tool_name"]
        return
    name = message.tool_name if message and message.role == "tool" else None
    item["tool_name"] = name or "工具结果"
    item["title"] = item["tool_name"]


def _merge_system(items: list[dict]) -> dict:
    content = "\n\n".join(
        str(item.get("content") or item.get("preview") or "").strip()
        for item in items
        if (item.get("content") or item.get("preview"))
    )
    first = items[0] if items else {}
    return {
        "id": "system:0",
        "type": "system",
        "title": "系统提示词",
        "tokens": sum(int(item.get("tokens") or 0) for item in items),
        "chars": sum(int(item.get("chars") or 0) for item in items),
        "preview": _clip(content, 800),
        "precision": "exact",
        "source": first.get("source") or {"type": "system_prompt"},
        "content": content or _clip(first.get("preview") or "", 800),
    }


def merge_category(payload: dict, category: dict) -> None:
    categories = payload.setdefault("categories", [])
    existing = next((item for item in categories if item.get("key") == category.get("key")), None)
    if existing is None:
        categories.append(category)
        return
    existing["items"] = (existing.get("items") or []) + (category.get("items") or [])
    existing["tokens"] = int(existing.get("tokens") or 0) + int(category.get("tokens") or 0)
    existing["label"] = existing.get("label") or category.get("label")


def normalize_payload(payload: dict | None, db=None) -> dict:
    """把 history 拆成用户/助手/摘要，并兼容旧 system 分段。"""
    if not isinstance(payload, dict):
        return {}
    out = copy.deepcopy(payload)
    grouped: dict[str, dict] = {}
    for category in out.get("categories") or []:
        key = str(category.get("key") or "")
        if key == "overhead":
            continue
        items = category.get("items") or []
        if key == "system" and len(items) > 1:
            items = [_merge_system(items)]
        for item in items:
            message = _source_message(item, db)
            if _is_tool_call(item, message):
                continue
            _restore_tool_result(item, key, message)
            item["title"] = _title(item)
            target = key
            if key == "current_query":
                target = "user_messages"
            elif key == "history":
                target = {
                    "user": "user_messages",
                    "assistant": "assistant_messages",
                    "tool": "tool_results",
                    "tool_result": "tool_results",
                    "conversation_summary": "conversation_summary",
                }.get(str(item.get("type") or ""), "history")
            entry = grouped.setdefault(target, {
                "key": target,
                "label": LABELS.get(target, category.get("label") or target),
                "tokens": 0,
                "pct": 0,
                "items": [],
            })
            if not entry["items"]:
                entry["label"] = LABELS.get(target, entry["label"])
            entry["items"].append(item)
            entry["tokens"] += int(item.get("tokens") or 0)
    categories = [grouped[key] for key in CATEGORY_ORDER if key in grouped]
    categories += [item for key, item in grouped.items() if key not in CATEGORY_ORDER]
    total = sum(int(item.get("tokens") or 0) for item in categories)
    for category in categories:
        category["pct"] = round(category["tokens"] / total * 100, 1) if total else 0
    out["categories"] = categories
    return out


def tool_timing(db, run: Run, item: dict) -> dict:
    """工具结果条目对应审计行的耗时；历史条目按来源 Run 回查。"""
    source = item.get("source") or {}
    source_run_id = str(source.get("run_id") or run.id)
    call_id = str(item.get("tool_call_id") or "")
    if source.get("type") == "message" and source.get("message_id"):
        message = db.get(Message, source["message_id"])
        if message and message.role == "tool":
            source_run_id = message.run_id or source_run_id
            if not call_id:
                call_id = str(message.tool_call_id or "")
    row = None
    if call_id:
        row = db.execute(
            select(ToolCall).where(
                ToolCall.run_id == source_run_id,
                ToolCall.llm_call_id == call_id,
            )
        ).scalars().first()
    if row is None:
        name = str(item.get("tool_name") or "")
        args = str(item.get("tool_args") or "")
        if name and args:
            row = db.execute(
                select(ToolCall).where(
                    ToolCall.run_id == source_run_id,
                    ToolCall.tool_name == name,
                    ToolCall.args_json == args,
                )
            ).scalars().first()
    if row is None or row.elapsed_ms is None:
        return {}
    return {"elapsed_ms": int(row.elapsed_ms)}


def timing_of(db, run: Run) -> dict:
    traces = list(
        db.execute(
            select(Trace).where(Trace.run_id == run.id).order_by(Trace.step)
        ).scalars()
    )
    model_steps = [item for item in traces if item.kind == "model"]
    total_ms = 0
    if run.started_at and run.ended_at:
        total_ms = int((as_utc(run.ended_at) - as_utc(run.started_at)).total_seconds() * 1000)
    return {
        "model_ms": sum(item.elapsed_ms for item in model_steps),
        "tool_ms": sum(item.elapsed_ms for item in traces if item.kind == "tool"),
        "total_ms": total_ms,
        "step_model_ms": [item.elapsed_ms for item in model_steps],
    }


def assistant_category(db, run_id: str) -> dict | None:
    """把该轮最终 assistant 回答补成分类；回答不在 prompt 快照里。"""
    rows = list(
        db.execute(
            select(Message)
            .where(
                Message.run_id == run_id,
                Message.role == "assistant",
                Message.tool_calls_json.is_(None),
            )
            .order_by(Message.seq)
        ).scalars()
    )
    items = []
    for message in rows:
        content = (message.content or "").strip()
        if not content:
            continue
        items.append({
            "id": f"assistant:{message.id}",
            "type": "assistant",
            "title": (_clip(content) or "助手回答"),
            "tokens": estimate_tokens(content),
            "chars": len(content),
            "preview": _clip(content, 800),
            "precision": "exact",
            "source": {"type": "message", "message_id": message.id},
            "content": content,
        })
    if not items:
        return None
    return {
        "key": "assistant_messages",
        "label": "助手消息",
        "tokens": sum(item["tokens"] for item in items),
        "pct": 0,
        "items": items,
    }
