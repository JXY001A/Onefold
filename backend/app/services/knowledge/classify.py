"""AI 分类建议（离线启发式基座，不自动创建分类）。"""

from __future__ import annotations

import asyncio
import json
import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from ...config import settings
from ...models import KnowledgeCategory
from .serializers import category_map, category_path, normalize_name


def suggest_category(
    db: Session,
    owner_key: str,
    *,
    title: str = "",
    summary: str = "",
    tags: list[str] | None = None,
) -> dict:
    cats = category_map(db, owner_key)
    active = [c for c in cats.values() if c.status == "active"]
    words = normalize_name(" ".join([title or "", summary or "", " ".join(tags or [])]))
    scored: list[tuple[int, KnowledgeCategory]] = []
    for cat in active:
        hay = normalize_name(" ".join([cat.name, cat.description or "", " ".join(cat.aliases or [])]))
        score = 0
        if normalize_name(cat.name) and normalize_name(cat.name) in words:
            score += 4
        for alias in cat.aliases or []:
            if normalize_name(alias) and normalize_name(alias) in words:
                score += 3
        tokens = [w for w in normalize_name(cat.name + " " + (cat.description or "")).split() if len(w) >= 2]
        score += sum(1 for token in set(tokens) if token in words)
        if score > 0:
            scored.append((score + (1 if cat.parent_id is not None else 0), cat))
    if scored:
        scored.sort(key=lambda item: (item[0], item[1].parent_id is not None), reverse=True)
        best = scored[0][1]
        return {
            "mode": "existing",
            "category_id": best.id,
            "category_path": category_path(best, cats),
            "confidence": round(min(0.95, 0.55 + scored[0][0] * 0.08), 2),
            "reason": f"标题/摘要/标签与「{best.name}」的说明或别名匹配",
        }
    # 没有匹配的现有分类：给出新建建议，但必须由用户确认后创建
    proposal = (tags[0] if tags else (title or "未命名主题")).strip()[:40]
    parent = next((c for c in active if c.parent_id is None and c.name in (title or "")), None)
    if parent is None:
        parent = next((c for c in active if c.parent_id is None), None)
    return {
        "mode": "new",
        "category_id": None,
        "category_path": "",
        "proposed_name": proposal,
        "proposed_parent_id": parent.id if parent else None,
        "proposed_parent_name": parent.name if parent else "",
        "confidence": 0.62,
        "reason": "现有分类没有明显匹配项，建议作为新分类候选项，需人工确认后创建",
        "requires_confirmation": True,
    }


def _active_category_brief(cats: list[KnowledgeCategory]) -> list[dict]:
    by_id = {c.id: c for c in cats}
    out = []
    for cat in cats:
        out.append(
            {
                "id": cat.id,
                "name": cat.name,
                "path": category_path(cat, by_id),
                "parent_id": cat.parent_id,
                "description": (cat.description or "")[:120],
                "aliases": (cat.aliases or [])[:6],
            }
        )
    return out


async def suggest_category_ai(
    db: Session,
    owner_key: str,
    *,
    title: str = "",
    summary: str = "",
    tags: list[str] | None = None,
    content: str = "",
) -> dict:
    """优先调用模型按内容分类；模型不可用时退回本地启发式。只给建议，不自动建分类。"""
    fallback = suggest_category(db, owner_key, title=title, summary=summary, tags=tags)
    if not settings.api_key or not settings.model:
        return fallback
    cats = [c for c in category_map(db, owner_key).values() if c.status == "active"]
    catalog = _active_category_brief(cats)
    try:
        from ...services import llm

        prompt = (
            "你是个人知识库的分类助手。根据页面内容判断最合适的分类：\n"
            "1. 优先复用已有分类，且只在明显合适、克制细分时选择已有分类；\n"
            "2. 已有分类都不合适时才建议新建分类，新建分类必须标记为候选项；\n"
            "3. 分类最多两层，新分类的上级只能是已有的一级分类（parent_id 可为 null）；\n"
            "4. 只输出 JSON，不要 markdown 代码块。\n"
            'JSON 格式：{"mode":"existing|new","category_id":"已有分类id或null","proposed_name":"新分类名或空",'
            '"proposed_parent_id":"上级分类id或null","confidence":0.0到1.0,"reason":"一句话理由"}'
        )
        user = (
            f"已有分类（JSON）：{json.dumps(catalog, ensure_ascii=False)}\n"
            f"页面标题：{title}\n页面摘要：{summary}\n标签：{', '.join(tags or [])}\n"
            f"正文节选：{content[:1200]}"
        )
        response = await asyncio.wait_for(
            llm.chat(
                [
                    {"role": "system", "content": prompt},
                    {"role": "user", "content": user},
                ],
                max_tokens=300,
                temperature=0.1,
            ),
            timeout=8,
        )
        raw = (response.choices[0].message.content or "").strip()
        raw = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw, flags=re.I | re.S)
        data = json.loads(raw)
        mode = data.get("mode")
        confidence = max(0.0, min(1.0, float(data.get("confidence", 0.7))))
        reason = str(data.get("reason") or "模型根据内容给出的分类建议")[:200]
        if mode == "existing":
            cat = db.get(KnowledgeCategory, str(data.get("category_id") or ""))
            if cat is not None and cat.owner_key == owner_key and cat.status == "active":
                return {
                    "mode": "existing",
                    "category_id": cat.id,
                    "category_path": category_path(cat, category_map(db, owner_key)),
                    "confidence": round(confidence, 2),
                    "reason": reason,
                }
        if mode == "new":
            name = str(data.get("proposed_name") or "").strip()[:40]
            parent = None
            parent_id = str(data.get("proposed_parent_id") or "").strip() or None
            if parent_id:
                pcat = db.get(KnowledgeCategory, parent_id)
                if pcat is not None and pcat.owner_key == owner_key and pcat.parent_id is None and pcat.status == "active":
                    parent = pcat
            if name:
                return {
                    "mode": "new",
                    "category_id": None,
                    "category_path": "",
                    "proposed_name": name,
                    "proposed_parent_id": parent.id if parent else None,
                    "proposed_parent_name": parent.name if parent else "",
                    "confidence": round(confidence, 2),
                    "reason": reason,
                    "requires_confirmation": True,
                }
    except Exception:
        # 分类建议不能阻断导入/创建：模型不可用或格式异常时退回启发式
        return fallback
    return fallback
