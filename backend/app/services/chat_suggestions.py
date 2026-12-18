"""新会话推荐问题：优先基于记忆、最近会话与知识库活动生成，否则回退到系统能力。"""

from __future__ import annotations

import re
from datetime import timedelta

from sqlalchemy import select

from ..db import SessionLocal
from ..knowledge_status import PageStatus
from ..models import Conversation, KnowledgePage, MemoryItem, MemorySetting, now
from .memory.memory_categories import normalize_category

# 系统能力兜底示例：用户没有任何个人数据时展示
CAPABILITY_SUGGESTIONS = [
    "整理一份带来源引用的行业调研简报",
    "基于我的知识库，生成一份学习路线图",
    "分析上传的数据文件并给出可视化结论",
    "把最近一次对话沉淀为可发布的知识页",
]

# 会话自动生成的占位标题不参与推荐
_GENERIC_CONVERSATION_TITLES = {
    "新对话",
    "新会话",
    "游客时期的会话",
    "你好",
    "继续任务",
    "继续",
}

# 记忆分类到推荐模板的映射；按“对行动最有指导性”的顺序挑选
_MEMORY_TEMPLATES: list[tuple[str, str]] = [
    ("项目", "围绕我的项目「{topic}」，梳理当前进展、风险与下一步计划"),
    ("目标", "结合我的目标「{topic}」，制定一份本周可执行的行动计划"),
    ("技能", "根据我的技能背景「{topic}」，推荐一个能补齐短板的练习项目"),
    ("兴趣", "围绕我关注的「{topic}」，整理值得深入研究的问题与资料"),
    ("偏好", "按照我的偏好「{topic}」，给出一份符合我习惯的输出方案"),
]


def _clip(text: str, limit: int) -> str:
    """压缩空白并截断过长标题/记忆主题，避免推荐问题变成一大段文本。"""
    value = re.sub(r"\s+", " ", str(text or "")).strip(" 。；;，,")
    if not value:
        return ""
    return value if len(value) <= limit else f"{value[:limit]}…"


def _memory_topic(text: str) -> str:
    """去掉记忆文本常见的「类别：」前缀，只保留可用于推荐的主题。"""
    value = str(text or "").strip()
    for sep in ("：", ":"):
        if sep in value:
            head, tail = value.split(sep, 1)
            if len(head) <= 12 and tail.strip():
                value = tail.strip()
                break
    return _clip(value, 30)


def _personal_suggestions(db, owner_key: str) -> list[str]:
    """按最近会话、知识库、有效记忆的顺序生成个人化推荐。"""
    suggestions: list[str] = []

    # 1) 最近一次有效会话：优先引导用户继续手头工作
    conv = db.execute(
        select(Conversation)
        .where(Conversation.owner_key == owner_key)
        .order_by(Conversation.updated_at.desc())
        .limit(8)
    ).scalars().all()
    recent_title = next(
        (
            _clip(item.title or "", 28)
            for item in conv
            if (item.title or "").strip()
            and (item.title or "").strip() not in _GENERIC_CONVERSATION_TITLES
        ),
        "",
    )
    if recent_title:
        suggestions.append(f"继续上次的「{recent_title}」：梳理已确认结论并列出下一步")

    # 2) 最近更新的知识页：引导用户沉淀或检查知识库内容
    pages = db.execute(
        select(KnowledgePage)
        .where(
            KnowledgePage.owner_key == owner_key,
            KnowledgePage.status != PageStatus.ARCHIVED.value,
        )
        .order_by(KnowledgePage.updated_at.desc())
        .limit(5)
    ).scalars().all()
    if pages:
        page_title = _clip(pages[0].title or "", 28)
        if page_title:
            suggestions.append(f"基于知识库《{page_title}》整理一份重点速查与常见误区")

    # 3) 长期记忆：按项目/目标/技能/兴趣/偏好优先挑选，忽略占位记忆
    setting = db.get(MemorySetting, owner_key)
    memory_enabled = True if setting is None else bool(setting.enabled)
    if memory_enabled:
        items = db.execute(
            select(MemoryItem)
            .where(MemoryItem.owner_key == owner_key, MemoryItem.status == "active")
            .order_by(MemoryItem.pinned.desc(), MemoryItem.updated_at.desc())
            .limit(30)
        ).scalars().all()
        memory_suggestions: list[str] = []
        by_category: dict[str, list[MemoryItem]] = {}
        for item in items:
            category = normalize_category(item.category)
            by_category.setdefault(category, []).append(item)
        for category, template in _MEMORY_TEMPLATES:
            for item in by_category.get(category, []):
                topic = _memory_topic(item.text)
                if len(topic) < 2:
                    continue
                memory_suggestions.append(template.format(topic=topic))
                break
        # 其他分类也允许补位，但优先级低于明确的项目/目标等
        for item in items:
            if len(memory_suggestions) >= 3:
                break
            category = normalize_category(item.category)
            if category in {name for name, _ in _MEMORY_TEMPLATES}:
                continue
            topic = _memory_topic(item.text)
            if len(topic) >= 2:
                memory_suggestions.append(f"结合我记录的「{topic}」，整理一份可执行的建议")
        suggestions.extend(memory_suggestions)

    unique: list[str] = []
    for item in suggestions:
        if item and item not in unique:
            unique.append(item)
    return unique


def build_suggestions(owner_key: str, *, limit: int = 3) -> dict:
    """返回给新会话空态的推荐问题；有个人数据时优先使用个人数据，不足再用能力兜底。"""
    safe_limit = max(1, min(int(limit or 3), 6))
    with SessionLocal() as db:
        personal = _personal_suggestions(db, owner_key)
    if personal:
        combined = personal[:safe_limit]
        source = "personal"
    else:
        combined = []
        source = "default"
    # 个人建议不足 3 条时用系统能力补位，保证空态不会只有一条孤零零的建议
    for item in CAPABILITY_SUGGESTIONS:
        if len(combined) >= safe_limit:
            break
        if item not in combined:
            combined.append(item)
    return {"suggestions": combined[:safe_limit], "source": source}
