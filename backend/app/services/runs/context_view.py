"""上下文快照读模型：兼容旧 payload，合并 system 并修正泛标题。"""

import copy
import json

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


def _tool_batches(db, run_id: str) -> list[list[tuple[Message, dict]]]:
    """按「assistant tool_calls → 后续 tool 消息」还原每一步的工具批次。"""
    rows = list(
        db.execute(
            select(Message).where(Message.run_id == run_id).order_by(Message.seq)
        ).scalars()
    )
    batches: list[list[tuple[Message, dict]]] = []
    current: list[tuple[Message, dict]] | None = None
    meta: dict[str, dict] = {}
    for message in rows:
        if message.role == "assistant" and message.tool_calls_json:
            try:
                calls = json.loads(message.tool_calls_json)
            except ValueError:
                calls = []
            current = []
            batches.append(current)
            for call in calls if isinstance(calls, list) else []:
                fn = call.get("function") or {}
                meta[str(call.get("id") or "")] = {
                    "name": str(fn.get("name") or ""),
                    "arguments": str(fn.get("arguments") or ""),
                }
        elif message.role == "tool":
            if current is None:
                continue
            current.append((message, meta.get(str(message.tool_call_id) or "", {})))
    return batches


def _recover_tool_item(message: Message, meta: dict) -> dict:
    text = str(message.content or "")
    name = str(message.tool_name or meta.get("name") or "工具结果")
    return {
        "id": f"tool_results:recovered:{message.tool_call_id or message.id}",
        "type": "tool_result",
        "title": name,
        "tokens": estimate_tokens(text),
        "chars": len(text),
        "preview": _clip(text, 800),
        "precision": "ref",
        "source": {"type": "message", "message_id": message.id, "run_id": message.run_id},
        "content": text[:4000],
        "tool_name": name,
        "tool_args": str(meta.get("arguments") or "")[:4000] or None,
        "tool_call_id": str(message.tool_call_id or "") or None,
    }


def repair_tool_results(
    db,
    run: Run,
    payload: dict,
    step_no: int,
    raw_payload: dict | None = None,
) -> None:
    """旧快照可能因体积截断丢掉工具条目；从落库消息补齐，保证面板可见。"""
    batches = _tool_batches(db, run.id)
    if not batches:
        return
    category = next(
        (item for item in payload.get("categories") or [] if item.get("key") == "tool_results"),
        None,
    )
    raw_category = next(
        (
            item
            for item in (raw_payload or {}).get("categories") or []
            if item.get("key") == "tool_results"
        ),
        None,
    )
    items = category.get("items") if category else []
    existing_calls = {str(item.get("tool_call_id") or "") for item in items or []}
    existing_messages = {
        str((item.get("source") or {}).get("message_id") or "") for item in items or []
    }
    recovered: list[dict] = []
    for batch in batches[: max(0, step_no)]:
        for message, meta in batch:
            call_id = str(message.tool_call_id or "")
            if call_id and call_id in existing_calls:
                continue
            if message.id in existing_messages:
                continue
            recovered.append(_recover_tool_item(message, meta))
    if not recovered:
        return
    if category is None:
        category = {
            "key": "tool_results",
            "label": LABELS["tool_results"],
            "tokens": 0,
            "pct": 0,
            "items": [],
        }
        payload.setdefault("categories", []).append(category)
    category["items"].extend(recovered)
    base_tokens = int((raw_category or {}).get("tokens") or 0)
    if base_tokens > 0:
        category["tokens"] = base_tokens
    else:
        category["tokens"] = int(category.get("tokens") or 0) + sum(
            int(entry.get("tokens") or 0) for entry in recovered
        )
    total = sum(int(entry.get("tokens") or 0) for entry in payload["categories"])
    for entry in payload["categories"]:
        entry["pct"] = (
            round(int(entry.get("tokens") or 0) / total * 100, 1) if total else 0
        )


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


def load_context_payload(db, run: Run, raw_payload: dict | None, step_no: int) -> dict:
    """上下文洞察唯一的读模型入口：规范化、补助手回答、修复旧快照工具条目。"""
    payload = normalize_payload(raw_payload, db)
    assistant = assistant_category(db, run.id)
    if assistant:
        merge_category(payload, assistant)
    repair_tool_results(db, run, payload, step_no, raw_payload)
    return payload
