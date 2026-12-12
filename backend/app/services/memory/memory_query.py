"""按关键词/类目检索长期记忆；当前用关键词 + 既有权重，预留混合检索替换点。"""

from sqlalchemy import select, update

from ...db import SessionLocal
from ...models import MemoryItem, now
from .memory_categories import normalize_category
from .memory_scoring import card_score, note_score, relevance

MAX_ITEMS = 8
MAX_FETCH = 500
TEXT_CHARS = 500


def _text(item: MemoryItem) -> str:
    return " ".join(
        part for part in (item.text, item.category or "", item.key or "") if part
    )


def _score(item: MemoryItem, query: str | None) -> tuple[float, float]:
    """返回 (排序分, 关键词相关度)。"""
    if not query:
        base = card_score(item) if item.kind == "card" else note_score(item, "")
        return base, 0.0
    rel = relevance(query, _text(item))
    if item.kind == "card":
        return 0.6 * rel + 0.4 * card_score(item), rel
    return note_score(item, query), rel


def _clip(text: str) -> str:
    value = (text or "").strip()
    return value if len(value) <= TEXT_CHARS else value[:TEXT_CHARS] + "…"


def search_memory(
    owner_key: str,
    *,
    query: str | None = None,
    kind: str = "all",
    category: str | None = None,
    limit: int = 5,
) -> list[dict]:
    """只读当前 owner 的 active 记忆；返回按分数排序的紧凑结构。"""
    if not owner_key:
        return []
    limit = max(1, min(limit, MAX_ITEMS))
    query = (query or "").strip() or None
    db = SessionLocal()
    try:
        stmt = select(MemoryItem).where(
            MemoryItem.owner_key == owner_key,
            MemoryItem.status == "active",
        )
        if kind in ("card", "note"):
            stmt = stmt.where(MemoryItem.kind == kind)
        if category:
            stmt = stmt.where(MemoryItem.category == normalize_category(category))
        items = list(db.execute(stmt.limit(MAX_FETCH)).scalars())

        ranked = []
        for item in items:
            score, rel = _score(item, query)
            if query and rel <= 0:
                continue
            ranked.append((score, item))
        ranked.sort(key=lambda pair: (pair[0], bool(pair[1].pinned)), reverse=True)
        selected = [item for _, item in ranked[:limit]]
        if not selected:
            return []

        db.execute(
            update(MemoryItem)
            .where(MemoryItem.id.in_([item.id for item in selected]))
            .values(usage_count=MemoryItem.usage_count + 1, last_used_at=now())
        )
        db.commit()
        return [
            {
                "id": item.id,
                "kind": item.kind,
                "category": normalize_category(item.category),
                "text": _clip(item.text),
                "confidence": item.confidence,
                "pinned": item.pinned,
                "mention_count": item.mention_count,
                "source_run_id": item.source_run_id,
                "updated_at": (
                    item.updated_at.isoformat() if item.updated_at else ""
                ),
            }
            for item in selected
        ]
    finally:
        db.close()
