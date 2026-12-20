"""上下文快照的历史/记忆/工具分类与百分比归一。"""

import json

from .snapshot_items import LABELS, MAX_ITEMS, item, note_kind, preview

NOTE_TITLES = {
    "conversation_summary": "会话摘要",
    "tool_notes": "历史工具调用摘要",
    "trim_notice": "裁剪提示",
    # 界面回传的隐藏诊断需要在上下文洞察中完整展示，用于定位问题
    "model_context": "界面上下文",
}


def _message_text(message: dict) -> str:
    text = str(message.get("content") or "")
    calls = message.get("tool_calls")
    if calls:
        text += "\n" + json.dumps(calls, ensure_ascii=False)
    return text


def _tool_meta(messages: list[dict]) -> dict[str, dict]:
    """tool_call_id → 工具名/参数；历史回放与当前轮都能取到。"""
    meta: dict[str, dict] = {}
    for message in messages:
        for call in message.get("tool_calls") or []:
            call_id = str(call.get("id") or "")
            fn = call.get("function") or {}
            if call_id:
                meta[call_id] = {
                    "name": str(fn.get("name") or ""),
                    "arguments": str(fn.get("arguments") or ""),
                }
    return meta


def history_items(messages: list[dict], query_index: int) -> dict[str, list[dict]]:
    buckets: dict[str, list[dict]] = {
        "history": [],
        "memory": [],
        "skill": [],
        "current_query": [],
        "tool_results": [],
    }
    tool_meta = _tool_meta(messages)
    for index, message in enumerate(messages):
        if index == 0 and message.get("role") == "system":
            continue
        text = _message_text(message)
        source = {
            "type": "message",
            "message_id": message.get("_mid"),
            "run_id": message.get("_rid"),
        }
        if index == query_index:
            buckets["current_query"].append(
                item(
                    "current_query:1",
                    "user",
                    preview(text) or "当前问题",
                    text,
                    "exact",
                    {"type": "current_query"},
                    content=text,
                )
            )
            continue
        if message.get("_note"):
            kind = note_kind(message)
            if kind == "document_refs":
                continue
            if kind == "conversation_summary" and message.get("_meta"):
                # 把摘要 ID/压缩区间写入条目 source，供上下文洞察标注压缩时点
                source = {**source, "summaries": (message.get("_meta") or {}).get("summaries") or []}
            if kind in ("user_memory", "memory_update"):
                buckets["memory"].append(
                    item(
                        f"memory:{index}",
                        "memory",
                        preview(text) or "长期记忆",
                        text,
                        "exact",
                        {"type": "memory_snapshot"},
                        content=text,
                    )
                )
            elif kind in ("skill", "skill_update"):
                buckets["skill"].append(
                    item(f"skill:{index}", "skill", preview(text) or "技能", text, "preview", source)
                )
            else:
                buckets["history"].append(
                    item(
                        f"history:{index}",
                        kind or "note",
                        NOTE_TITLES.get(kind) or preview(text) or LABELS["history"],
                        text,
                        "preview",
                        source,
                        # 界面上下文保留完整正文，便于在上下文洞察中排查（总大小由快照上限兜底）
                        content=text if kind == "model_context" else text[:4000],
                    )
                )
            continue
        role = str(message.get("role") or "message")
        tool_calls = message.get("tool_calls") or []
        names = [
            str((call.get("function") or {}).get("name") or "tool")
            for call in tool_calls
        ]
        title = preview(text) or {"user": "用户消息", "assistant": "助手消息", "tool": "工具结果"}.get(role, role)
        item_type = role
        tool_name = None
        tool_args = None
        if role == "tool":
            call_meta = tool_meta.get(str(message.get("tool_call_id") or ""), {})
            tool_name = str(message.get("name") or call_meta.get("name") or "工具")
            tool_args = str(call_meta.get("arguments") or "")
            title = tool_name
            item_type = "tool_result"
        if role == "assistant" and tool_calls:
            title = "工具调用 · " + ", ".join(names)
        target = "tool_results" if (index > query_index or tool_calls) else "history"
        precision = "ref" if message.get("_mid") else "preview"
        entry = item(
            f"{target}:{index}",
            item_type,
            title,
            text,
            precision,
            source,
            content=text[:4000] if role == "tool" else None,
        )
        if role == "tool":
            entry["tool_name"] = tool_name
            entry["tool_args"] = tool_args[:4000] if tool_args else None
            entry["tool_call_id"] = str(message.get("tool_call_id") or "") or None
        if role == "assistant" and tool_calls:
            entry["tool_call"] = True
        buckets[target].append(entry)
    return buckets


def categories(buckets: dict[str, list[dict]], prompt_tokens: int) -> list[dict]:
    result = []
    raw_total = 0
    for key, items in buckets.items():
        unique = items[:MAX_ITEMS]
        tokens = sum(entry["tokens"] for entry in unique)
        raw_total += tokens
        result.append({"key": key, "label": LABELS[key], "tokens": tokens, "items": unique})
    if prompt_tokens <= 0:
        prompt_tokens = raw_total
    scale = prompt_tokens / raw_total if raw_total > 0 else 1.0
    for category in result:
        category["tokens"] = round(category["tokens"] * scale)
        category["pct"] = (
            round(category["tokens"] / prompt_tokens * 100, 1) if prompt_tokens else 0
        )
    if prompt_tokens and result:
        diff = round(100.0 - sum(category["pct"] for category in result), 1)
        if diff:
            result[0]["pct"] = round(result[0]["pct"] + diff, 1)
    return result
