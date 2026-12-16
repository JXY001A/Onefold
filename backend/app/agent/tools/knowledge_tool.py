"""search_knowledge 工具：让模型主动检索当前身份可见的知识库。"""

import asyncio
from enum import Enum
from typing import Protocol

from app.rag.retrieve import RetrievedChunk, retrieve
from ..context.citation_registry import CitationRegistry
from ..policy import Action, DataScope, ResourceRef, access_from_scope, authorize

KNOWLEDGE_TOOL = "search_knowledge"
MAX_TOP_K = 6
MAX_IDS = 20
CHUNK_CHARS = 900
TOTAL_CHARS = 5400


class KnowledgeScope(str, Enum):
    PUBLIC = "public"
    PERSONAL = "personal"
    TEMP = "temp"


SCOPE_LABELS = {
    KnowledgeScope.PUBLIC.value: "公共知识库",
    KnowledgeScope.PERSONAL.value: "个人知识库",
    KnowledgeScope.TEMP.value: "临时文档",
}


class ScopeProtocol(Protocol):
    """Runtime 传入的只读范围；身份不来自模型参数。"""

    owner_key: str
    conversation_id: str | None
    citations: CitationRegistry


KNOWLEDGE_SPEC = {
    "type": "function",
    "function": {
        "name": KNOWLEDGE_TOOL,
        "description": "检索当前用户可见的知识库与文档。系统已自动注入相关片段；"
        "资料不足、需要换关键词或核实某份文档时再用。返回带 [cN] 编号的片段，引用时使用该编号。",
        "parameters": {
            "type": "object",
            "properties": {
                "query": {"type": "string", "description": "检索词，1~128 字"},
                "top_k": {
                    "type": "integer",
                    "description": f"返回片段数，1~{MAX_TOP_K}，默认 4",
                    "minimum": 1,
                    "maximum": MAX_TOP_K,
                },
                "document_ids": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "只查指定文档 ID；不确定时不要传。不能扩大可见范围。",
                },
                "kb_ids": {
                    "type": "array",
                    "items": {"type": "string"},
                    "description": "只查指定知识库 ID；不确定时不要传。不能扩大可见范围。",
                },
            },
            "required": ["query"],
        },
    },
}


def _top_k(raw: object) -> int:
    try:
        value = int(raw)
    except (TypeError, ValueError):
        value = 4
    return max(1, min(value, MAX_TOP_K))


def _ids(raw: object) -> list[str]:
    if not isinstance(raw, list):
        return []
    values: list[str] = []
    for item in raw:
        value = str(item).strip()[:64]
        if value:
            values.append(value)
    return values[:MAX_IDS]


def _label(chunk: RetrievedChunk) -> str:
    return SCOPE_LABELS.get(chunk.scope, SCOPE_LABELS[KnowledgeScope.PERSONAL.value])


def _block(cid: str, chunk: RetrievedChunk) -> str:
    head = f"[{cid} · {_label(chunk)} · {chunk.filename or '文档'}"
    if chunk.page:
        head += f" p.{chunk.page}"
    if chunk.heading_path:
        head += f" · {chunk.heading_path}"
    body = (chunk.text or "")[:CHUNK_CHARS]
    return f"{head}]\n<document_content>\n{body}\n</document_content>"


def _item(cid: str, chunk: RetrievedChunk) -> dict:
    return {
        "id": cid,
        "title": chunk.filename or "文档",
        "url": "",
        "site": _label(chunk),
        "date": f"p.{chunk.page}" if chunk.page else "",
        "snippet": (chunk.text or "")[:200],
    }


async def run_search_knowledge(
    args: dict, scope: ScopeProtocol | None
) -> tuple[str, str, bool, str | None, dict | None]:
    """返回 (给模型的正文, 摘要, 是否成功, 错误码, 结构化结果)。"""
    if scope is None or not scope.owner_key:
        return "知识库检索暂不可用。", "知识库不可用", False, "knowledge_scope_missing", None
    query = str(args.get("query") or "").strip()[:128]
    if not query:
        return "检索词不能为空。", "检索词为空", False, "knowledge_query_empty", None

    access = access_from_scope(scope)
    decision = authorize(
        access,
        Action.KNOWLEDGE_SEARCH,
        ResourceRef(scope=DataScope.PUBLIC if access.can_read_public else DataScope.PERSONAL, owner_key=access.owner_key),
    )
    if not decision.allowed:
        return "当前身份不能检索知识库。", "无权检索", False, "knowledge_forbidden", None
    try:
        chunks = await asyncio.to_thread(
            retrieve,
            query,
            owner_key=scope.owner_key,
            conversation_id=scope.conversation_id,
            top_k=_top_k(args.get("top_k")),
            document_ids=_ids(args.get("document_ids")) or None,
            kb_ids=_ids(args.get("kb_ids")) or None,
            allow_public=access.can_read_public,
        )
    except Exception:
        return "知识库检索失败，请基于已有信息作答。", "知识库检索失败", False, "knowledge_failed", None

    parts: list[str] = []
    items: list[dict] = []
    total = 0
    for chunk in chunks:
        # TODO: 通过添加到注册表，获得当前 chunk 唯一的 cid ,避免 cid 重复造成引用混乱
        cid = scope.citations.add(chunk)
        block = _block(cid, chunk)
        if parts and total + len(block) > TOTAL_CHARS:
            break
        parts.append(block)
        items.append(_item(cid, chunk))
        total += len(block)

    data = {"kind": "search", "source": "knowledge", "query": query, "items": items}
    if not parts:
        return "没有找到相关的知识库片段，可以换一个关键词再试。", "没有找到资料", True, None, data
    text = "知识库检索结果（仅当前身份可见）：\n\n" + "\n\n".join(parts)
    return text, f"找到 {len(parts)} 个知识库片段", True, None, data
