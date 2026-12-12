"""上下文快照：把一次模型请求还原成可观测的分类与条目。"""

import json

from app.services.infra.usage import read_cache_usage, read_usage
from .snapshot_history import categories, history_items
from .snapshot_items import LABELS, item, rag_items, system_items, tool_items

MAX_BYTES = 64 * 1024


def _size(payload: dict) -> int:
    return len(json.dumps(payload, ensure_ascii=False).encode("utf-8"))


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
            victim = next(
                (
                    category
                    for key in ("tool_results", "history", "rag")
                    for category in ordered
                    if category["key"] == key and category["items"]
                ),
                None,
            )
            if victim is None:
                return None
            victim["items"].pop(0)
            payload["truncated"] = True
        return payload
    except Exception:
        return None
