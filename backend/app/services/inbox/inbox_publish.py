"""领域侧消息构造：记忆提取是首期类型，后续类型在这里扩展。"""

from .inbox_store import publish


def _snippet(text: str, limit: int = 42) -> str:
    value = " ".join((text or "").split())
    return value if len(value) <= limit else value[:limit] + "…"


def publish_memory_extracted(
    db,
    *,
    owner_key: str,
    owner_kind: str,
    conversation_id: str,
    run_id: str,
    job_id: str | None,
    changes: list[dict],
    counts: dict,
) -> bool:
    if not changes:
        return False
    items = [
        {
            "id": item.get("memory_id"),
            "text": item.get("text") or item.get("summary") or "",
            "category": item.get("category") or "",
            "action": item.get("action") or "add",
        }
        for item in changes
    ]
    preview = "、".join(_snippet(item["text"], 20) for item in items[:2] if item["text"])
    title = f"已记住 {len(items)} 条新信息" if any(
        item["action"] == "add" for item in items
    ) else f"已更新 {len(items)} 条记忆"
    body = preview or "记忆中心已更新"
    return publish(
        db,
        owner_key=owner_key,
        owner_kind=owner_kind,
        type="memory.extracted",
        title=title,
        body=body,
        payload={
            "conversation_id": conversation_id,
            "run_id": run_id,
            "items": items,
            "counts": counts,
            "memory_ids": [item["id"] for item in items if item.get("id")],
        },
        dedupe_key=f"memory_job:{job_id or run_id}",
    )
