"""上下文快照：把一次模型请求还原成可观测的分类与条目。"""

import json

from app.services.infra.usage import read_cache_usage, read_usage
from .snapshot_history import categories, history_items
from .snapshot_items import LABELS, item, rag_items, system_items, tool_items

MAX_BYTES = 64 * 1024


def _size(payload: dict) -> int:
    return len(json.dumps(payload, ensure_ascii=False).encode("utf-8"))


def _strip_oldest_content(ordered: list[dict], keys: set[str]) -> bool:
    """先丢详情正文，保留条目元数据；工具调用仍能在面板里列出来。"""
    for category in ordered:
        if category["key"] not in keys:
            continue
        for entry in category["items"]:
            if entry.pop("content", None) is not None:
                return True
    return False


def _trim_oldest_preview(ordered: list[dict], keys: set[str], limit: int) -> bool:
    for category in ordered:
        if category["key"] not in keys:
            continue
        for entry in category["items"]:
            text = str(entry.get("preview") or "")
            if len(text) > limit + 1:
                entry["preview"] = text[:limit] + "…"
                return True
    return False


def _drop_oldest_item(ordered: list[dict], key: str) -> bool:
    for category in ordered:
        if category["key"] == key and category["items"]:
            category["items"].pop(0)
            return True
    return False


def _shrink(ordered: list[dict]) -> bool:
    """按“压缩正文 → 缩短预览 → 丢旧历史 → 最后才丢工具条目”的顺序收缩。"""
    if _strip_oldest_content(ordered, {"history"}):
        return True
    if _trim_oldest_preview(ordered, {"history"}, 200):
        return True
    if _strip_oldest_content(ordered, {"tool_results"}):
        return True
    if _trim_oldest_preview(ordered, {"tool_results"}, 300):
        return True
    if _strip_oldest_content(ordered, {"system", "tools"}):
        return True
    if _trim_oldest_preview(ordered, {"system", "tools"}, 400):
        return True
    if _drop_oldest_item(ordered, "history"):
        return True
    if _drop_oldest_item(ordered, "rag"):
        return True
    if _drop_oldest_item(ordered, "memory"):
        return True
    if _drop_oldest_item(ordered, "skill"):
        return True
    if _trim_oldest_preview(ordered, {"history", "rag", "memory", "skill"}, 80):
        return True
    # 工具调用清单是最后才牺牲的内容；正常 6 次调用的会话不会走到这里。
    if _drop_oldest_item(ordered, "tool_results"):
        return True
    if _drop_oldest_item(ordered, "system"):
        return True
    return _drop_oldest_item(ordered, "tools")


def build_context_snapshot(
    *,
    step: int,
    messages: list[dict],
    status_bar: dict,
    tools: list[dict],
    chunks: list[dict],
    usage: dict | None,
) -> dict | None:
    """采集失败返回 None；调用方只负责跳过。"""
    try:
        prompt_tokens, completion_tokens = read_usage(usage)
        cache_hit, cache_miss = read_cache_usage(usage)
        estimated = not bool(usage) or prompt_tokens <= 0
        query_index = max(
            (
                index
                for index, message in enumerate(messages)
                if message.get("role") == "user" and not message.get("_note")
            ),
            default=len(messages) - 1,
        )
        buckets = history_items(messages, query_index)
        buckets["system"] = system_items(messages)
        buckets["tools"] = tool_items(tools)
        buckets["rag"] = rag_items(chunks)
        status_text = str(status_bar.get("content") or "")
        buckets["status"] = (
            [
                item(
                    "status:1",
                    "status",
                    "Agent 状态栏",
                    status_text,
                    "exact",
                    {"type": "status_bar"},
                    content=status_text,
                )
            ]
            if status_text
            else []
        )
        ordered = categories(
            {key: buckets[key] for key in LABELS if key in buckets},
            prompt_tokens,
        )
        if prompt_tokens <= 0:
            prompt_tokens = sum(category["tokens"] for category in ordered)
        payload = {
            "version": 2,
            "step": step,
            "usage": {
                "prompt_tokens": prompt_tokens,
                "completion_tokens": completion_tokens,
                "cache_hit_tokens": cache_hit,
                "cache_miss_tokens": cache_miss,
                "estimated": estimated,
            },
            "categories": ordered,
        }
        while _size(payload) > MAX_BYTES:
            if not _shrink(ordered):
                return None
            payload["truncated"] = True
        return payload
    except Exception:
        return None
