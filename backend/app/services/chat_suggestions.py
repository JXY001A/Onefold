"""新会话推荐问题：优先用 OpenRouter 便宜模型基于个人活动生成，失败回退规则。"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import random
import re
import time
from datetime import timedelta

import httpx
from sqlalchemy import select

from ..config import settings
from ..db import SessionLocal
from ..knowledge_status import PageStatus
from ..models import Conversation, KnowledgePage, MemoryItem, MemorySetting
from .memory.memory_categories import normalize_category

logger = logging.getLogger("onefold.suggestions")

# 系统能力兜底示例：无个人数据或模型不可用时展示，尽量具体、可直接执行并覆盖平台独特能力
CAPABILITY_SUGGESTIONS = [
    "联网检索本周 AI Agent 领域的重要进展，整理成带来源链接的简报",
    "从知识库中对比两份文档的观点差异，并标注引用来源",
    "用带事件标注的趋势图复盘近一个月黄金走势与关键拐点",
    "把「贝叶斯定理」做成一个可交互的单文件 HTML 知识页",
    "用 Python 跑一组数据对比两种方案，并画出柱状图与结论",
    "围绕一个技术选型问题，生成多方案对比表与推荐结论",
    "画一张多方案能力对比雷达图，并解释各项得分差异",
    "用漏斗图拆解用户转化流程，定位流失最严重的环节",
    "给一组数据做箱线分布分析，找出异常值并解释原因",
    "把这次讨论整理成 Markdown 知识页草稿，补上速查表和目录",
    "用 K 线图和事件标注复盘一段行情走势与涨跌原因",
    "上传一份 PDF，提取关键结论、风险与可行动的待办",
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

_MODEL_SYSTEM_PROMPT = """你是 Onefold 的新会话推荐问题生成器。
根据用户的近期会话、知识页与长期记忆，生成适合直接点击发送的中文问题。
平台当前能力（只用于判断推荐方向，不要在问题里机械罗列功能名）：
- 联网搜索并给出带来源引用的回答；解析上传的 PDF / 文档 / 图片并提取信息；
- 知识库检索、个人知识页草稿与分类管理、Markdown 和单文件 HTML 交互知识页；
- 12 类统计图表（折线/面积/柱状/组合/饼图/散点/雷达/漏斗/仪表盘/热力/箱线/K 线），支持事件、区间、参考线标注，并可保存到 Markdown 知识页；
- Python/Node 代码执行与数据处理、长期记忆、Skill 扩展。

要求：
1. 每条 12-32 个汉字，必须包含具体对象、动作和明确产物，让用户想直接点击；避免“学习路线图”“长文档压缩”“行业调研简报”这类空泛说法；
2. 优先延续最近的会话或知识页，其次结合项目、目标、技能、兴趣、偏好；
3. 至少 1 条结合平台独特能力（图表标注、HTML 交互知识页、知识库对比、代码计算、联网引用等），但不要生硬；3 条方向尽量不同，最多 1 条图表类；
4. 不要编造用户未提供的信息，不要在问题里写“根据记忆/根据上下文”；
5. 只输出 JSON：{"suggestions":["问题1","问题2","问题3"]}，不要 Markdown 或解释。"""

_OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions"
_CACHE_MAX = 512
# 提示词/能力池升级时递增，让进程内缓存自动失效，避免继续展示旧版推荐问
_SUGGESTIONS_PROMPT_VERSION = 2

# owner_key -> (context_signature, expire_monotonic, result)
_CACHE: dict[str, tuple[str, float, dict]] = {}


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


def _collect_context(db, owner_key: str) -> dict:
    """收集生成推荐所需的精简个人上下文（只包含标题与短记忆文本）。"""
    conv_titles: list[str] = []
    convs = db.execute(
        select(Conversation)
        .where(Conversation.owner_key == owner_key)
        .order_by(Conversation.updated_at.desc())
        .limit(10)
    ).scalars().all()
    for item in convs:
        title = _clip(item.title or "", 40)
        if title and title not in _GENERIC_CONVERSATION_TITLES and title not in conv_titles:
            conv_titles.append(title)
        if len(conv_titles) >= 5:
            break

    page_titles: list[str] = []
    pages = db.execute(
        select(KnowledgePage)
        .where(
            KnowledgePage.owner_key == owner_key,
            KnowledgePage.status != PageStatus.ARCHIVED.value,
        )
        .order_by(KnowledgePage.updated_at.desc())
        .limit(5)
    ).scalars().all()
    for page in pages:
        title = _clip(page.title or "", 40)
        if title and title not in page_titles:
            page_titles.append(title)

    setting = db.get(MemorySetting, owner_key)
    memory_enabled = True if setting is None else bool(setting.enabled)
    memories: list[dict] = []
    if memory_enabled:
        items = db.execute(
            select(MemoryItem)
            .where(MemoryItem.owner_key == owner_key, MemoryItem.status == "active")
            .order_by(MemoryItem.pinned.desc(), MemoryItem.updated_at.desc())
            .limit(30)
        ).scalars().all()
        for item in items:
            text = _clip(item.text or "", 80)
            if len(text) < 2:
                continue
            memories.append({"category": normalize_category(item.category), "text": text})
            if len(memories) >= 16:
                break

    return {
        "conversations": conv_titles,
        "pages": page_titles,
        "memories": memories,
        "has_personal": bool(conv_titles or page_titles or memories),
    }


def _collect_context_for_owner(owner_key: str) -> dict:
    with SessionLocal() as db:
        return _collect_context(db, owner_key)


def _personal_suggestions_from_context(context: dict) -> list[str]:
    """规则生成：按最近会话、知识库、有效记忆的顺序产出个人化推荐。"""
    suggestions: list[str] = []
    if context["conversations"]:
        suggestions.append(f"继续上次的「{context['conversations'][0]}」：梳理已确认结论并列出下一步")
    if context["pages"]:
        suggestions.append(f"基于知识库《{context['pages'][0]}》整理一份重点速查与常见误区")

    memories = context["memories"]
    by_category: dict[str, list[dict]] = {}
    for item in memories:
        by_category.setdefault(item["category"], []).append(item)
    for category, template in _MEMORY_TEMPLATES:
        for item in by_category.get(category, []):
            topic = _memory_topic(item["text"])
            if len(topic) < 2:
                continue
            suggestions.append(template.format(topic=topic))
            break
    known_categories = {name for name, _ in _MEMORY_TEMPLATES}
    for item in memories:
        if len(suggestions) >= 4:
            break
        if item["category"] in known_categories:
            continue
        topic = _memory_topic(item["text"])
        if len(topic) >= 2:
            suggestions.append(f"结合我记录的「{topic}」，整理一份可执行的建议")

    unique: list[str] = []
    for item in suggestions:
        if item and item not in unique:
            unique.append(item)
    return unique


def _rule_result(context: dict, limit: int = 3) -> dict:
    """规则兜底结果：个人建议优先，不足时用系统能力补齐。"""
    safe_limit = max(1, min(int(limit or 3), 6))
    personal = _personal_suggestions_from_context(context)
    if personal:
        combined = personal[:safe_limit]
        source = "personal"
    else:
        combined = []
        source = "default"
    # 无个人数据时随机抽取能力示例，避免每个首次访问的游客都看到同一组问题；
    # 个人建议不足时同样从剩余能力里随机补位。
    remaining = [item for item in CAPABILITY_SUGGESTIONS if item not in combined]
    need = max(0, safe_limit - len(combined))
    if need and remaining:
        combined.extend(random.sample(remaining, min(need, len(remaining))))
    return {"suggestions": combined[:safe_limit], "source": source}


def build_suggestions(owner_key: str, *, limit: int = 3) -> dict:
    """纯规则版本（测试/兜底使用）：有个人数据优先个人数据，否则系统能力。"""
    context = _collect_context_for_owner(owner_key)
    return _rule_result(context, limit)


def _parse_model_suggestions(raw: str, *, limit: int = 3) -> list[str] | None:
    """校验模型返回的 JSON 推荐问题；格式不合法时返回 None 触发规则兜底。"""
    text = (raw or "").strip()
    if not text:
        return None
    fence = re.match(r"^```(?:json)?\s*(.*?)\s*```$", text, re.S | re.I)
    if fence:
        text = fence.group(1).strip()
    try:
        parsed = json.loads(text)
    except (TypeError, ValueError):
        start, end = text.find("{"), text.rfind("}")
        if start < 0 or end <= start:
            return None
        try:
            parsed = json.loads(text[start : end + 1])
        except (TypeError, ValueError):
            return None
    items = parsed.get("suggestions") if isinstance(parsed, dict) else parsed
    if not isinstance(items, list):
        return None
    out: list[str] = []
    seen: set[str] = set()
    for item in items:
        if not isinstance(item, str):
            continue
        question = re.sub(r"\s+", " ", item).strip().strip("\"“”").strip()
        if len(question) < 5:
            continue
        if len(question) > 48:
            question = f"{question[:48].rstrip()}…"
        if question in seen:
            continue
        seen.add(question)
        out.append(question)
        if len(out) >= max(1, limit):
            break
    return out or None


def _cache_get(owner_key: str, signature: str) -> dict | None:
    entry = _CACHE.get(owner_key)
    if entry is None:
        return None
    cached_sig, expires_at, result = entry
    if cached_sig != signature or time.monotonic() >= expires_at:
        _CACHE.pop(owner_key, None)
        return None
    return result


def _cache_put(owner_key: str, signature: str, result: dict, ttl_s: float) -> None:
    if len(_CACHE) >= _CACHE_MAX and owner_key not in _CACHE:
        # 简洁淘汰：删除最早过期的条目，避免无限增长
        oldest = min(_CACHE, key=lambda key: _CACHE[key][1])
        _CACHE.pop(oldest, None)
    _CACHE[owner_key] = (signature, time.monotonic() + max(1.0, float(ttl_s)), result)


async def _model_suggestions(context: dict, *, limit: int = 3) -> list[str] | None:
    """调用 OpenRouter 便宜模型生成推荐问；任何异常/超时都返回 None 走规则兜底。"""
    if not settings.openrouter_api_key or not settings.suggestions_model:
        return None
    payload_context = {
        "recent_conversations": context["conversations"],
        "recent_knowledge_pages": context["pages"],
        "memories": context["memories"][:12],
    }
    body = {
        "model": settings.suggestions_model,
        "messages": [
            {"role": "system", "content": _MODEL_SYSTEM_PROMPT},
            {"role": "user", "content": json.dumps(payload_context, ensure_ascii=False)},
        ],
        "temperature": settings.suggestions_temperature,
        "max_tokens": settings.suggestions_max_tokens,
        "response_format": {"type": "json_object"},
    }
    timeout_s = max(1.0, float(settings.suggestions_timeout_s))
    timeout = httpx.Timeout(timeout_s, connect=min(1.5, timeout_s))
    try:
        async with httpx.AsyncClient(timeout=timeout, trust_env=False) as client:
            response = await client.post(
                _OPENROUTER_CHAT_URL,
                headers={
                    "Authorization": f"Bearer {settings.openrouter_api_key}",
                    "Content-Type": "application/json",
                    "X-Title": "Onefold",
                },
                json=body,
            )
        if response.status_code >= 400:
            logger.warning("suggestion model returned HTTP %s; fallback to rules", response.status_code)
            return None
        content = (
            (response.json().get("choices") or [{}])[0].get("message", {}).get("content") or ""
        )
        return _parse_model_suggestions(str(content), limit=limit)
    except Exception as exc:  # noqa: BLE001 - 推荐问失败不能影响页面
        logger.warning("suggestion model unavailable (%s); fallback to rules", type(exc).__name__)
        return None


async def generate_suggestions(owner_key: str, *, limit: int = 3) -> dict:
    """生成推荐问：个人上下文走便宜模型，失败/超时/无上下文时回退规则。"""
    safe_limit = max(1, min(int(limit or 3), 6))
    context = await asyncio.to_thread(_collect_context_for_owner, owner_key)
    fallback = _rule_result(context, safe_limit)
    if not context["has_personal"]:
        return fallback

    signature = hashlib.sha1(
        json.dumps(
            {"version": _SUGGESTIONS_PROMPT_VERSION, "context": context},
            ensure_ascii=False,
            sort_keys=True,
        ).encode("utf-8")
    ).hexdigest()
    cached = _cache_get(owner_key, signature)
    if cached is not None:
        return cached

    model_items = await _model_suggestions(context, limit=safe_limit)
    if model_items:
        combined = list(model_items)
        for item in fallback["suggestions"]:
            if len(combined) >= safe_limit:
                break
            if item not in combined:
                combined.append(item)
        result = {"suggestions": combined[:safe_limit], "source": "model"}
        _cache_put(owner_key, signature, result, settings.suggestions_cache_ttl_s)
        return result

    _cache_put(owner_key, signature, fallback, settings.suggestions_failure_cache_ttl_s)
    return fallback
