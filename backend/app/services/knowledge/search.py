"""知识库搜索：已发布页面走 RAG chunk 检索，未发布内容保留元数据兜底。"""

from __future__ import annotations

import re

import jieba
from sqlalchemy.orm import Session

from ...knowledge_status import PageStatus
from ...models import KnowledgePage, KnowledgePageVersion
from ...rag.retrieve import retrieve_chunks
from . import store
from .errors import KnowledgeError

VALID_STATUSES = {"inbox", "draft", "published", "archived"}
# 中文单字虚词/常用动词：不参与词法召回与关键词校验，避免“都/算/与/度”把无关片段拉进来
_STOP_SINGLE = set("的了和与及或在是都也就还又很太更最不没有为以于而但卻算把被让给对从到向跟同之其这那哪吗呢吧啊哦嗯一个些点着过地得度")
_STOP_WORDS = {
    "什么", "怎么", "为什么", "如何", "哪些", "哪个", "这个", "那个", "这些", "那些",
    "可以", "需要", "一个", "我们", "你们", "他们", "以及", "或者", "进行", "关于",
    "对于", "如果", "但是", "因为", "所以", "就是", "不是", "还是", "已经", "正在",
    "可能", "应该", "能够", "没有", "是否", "多少", "哪里", "时候", "一下", "这样",
}


def _terms(query: str) -> list[str]:
    """用于词法召回、片段截取与前端高亮的词项：去掉单字停用词，按长度去重。"""
    result: list[str] = []
    seen: set[str] = set()
    for raw in jieba.cut(query or ""):
        term = raw.strip()
        if not term or len(term) > 40 or not re.search(r"[\w\u4e00-\u9fff]", term):
            continue
        if (len(term) == 1 and term in _STOP_SINGLE) or term in _STOP_WORDS:
            continue
        low = term.lower()
        if low in seen:
            continue
        seen.add(low)
        result.append(term)
        if len(result) >= 12:
            break
    if not result and query.strip():
        result = [query.strip()[:40]]
    result.sort(key=len, reverse=True)
    return result


def _snippet(text: str, query: str, terms: list[str], max_len: int = 180) -> str:
    clean = re.sub(r"\s+", " ", text or "").strip()
    if not clean:
        return ""
    lower = clean.lower()
    positions: list[int] = []
    for term in [*terms, query]:
        low = (term or "").strip().lower()
        if not low:
            continue
        idx = lower.find(low)
        if idx >= 0:
            positions.append(idx)
    if positions:
        idx = min(positions)
        start = max(0, idx - 60)
        end = min(len(clean), max(start + max_len, idx + 120))
        snippet = clean[start:end]
        if start > 0:
            snippet = "…" + snippet
        if end < len(clean):
            snippet = snippet + "…"
        return snippet
    return clean[:max_len] + ("…" if len(clean) > max_len else "")


def _metadata_snippet(db: Session, page: KnowledgePage, query: str, terms: list[str]) -> str:
    candidates = [page.summary or ""]
    if page.format == "markdown":
        version_id = page.current_published_version_id or page.pending_version_id
        if version_id:
            version = db.get(KnowledgePageVersion, version_id)
            if version is not None and version.markdown_content:
                candidates.append(version.markdown_content)
    query_low = query.lower()
    for text in candidates:
        low = (text or "").lower()
        if query_low in low or any(term.lower() in low for term in terms):
            return _snippet(text, query, terms)
    return _snippet(page.summary or "", query, terms)


def search_knowledge(
    db: Session,
    owner_key: str,
    query: str,
    *,
    status: str | None = None,
    limit: int = 12,
) -> dict:
    q = (query or "").strip()[:200]
    if not q:
        return {"query": "", "items": [], "total": 0, "mode": "empty", "reranked": False}
    if status and status not in VALID_STATUSES:
        raise KnowledgeError("非法状态筛选")
    limit = max(1, min(limit, 30))
    terms = _terms(q)
    items: list[dict] = []
    represented_pages: set[str] = set()
    reranked = False

    # 已发布知识页走 RAG chunk 检索；草稿/待确认/归档不进入 RAG，由下面的元数据兜底
    if status in (None, "", "published"):
        chunks, reranked = retrieve_chunks(
            q,
            owner_key,
            top_k=min(limit * 2, 30),
            db=db,
            source_kind="knowledge_page",
            any_terms=True,
            require_terms=terms,
            prefer_lexical=True,
            query_tokens=terms,
            use_rerank=False,
        )
        page_ids = {chunk.page_id for chunk in chunks if chunk.page_id}
        page_rows = (
            db.query(KnowledgePage)
            .filter(KnowledgePage.owner_key == owner_key, KnowledgePage.id.in_(page_ids))
            .all()
            if page_ids
            else []
        )
        pages = {page.id: page for page in page_rows}
        for chunk in chunks:
            if len(items) >= limit:
                break
            if not chunk.page_id:
                continue
            page = pages.get(chunk.page_id)
            if (
                page is None
                or page.status != PageStatus.PUBLISHED.value
                or page.current_published_version_id != chunk.version_id
            ):
                continue
            info = store.serialize_page(db, page)
            items.append(
                {
                    "kind": "chunk",
                    "chunk_id": chunk.chunk_id,
                    "page_id": page.id,
                    "version_id": chunk.version_id,
                    "title": page.title,
                    "category_path": info["category_path"],
                    "format": page.format,
                    "status": page.status,
                    "heading_path": chunk.heading_path or chunk.section_anchor or "",
                    "section_anchor": chunk.section_anchor,
                    "snippet": _snippet(chunk.text, q, terms),
                    "terms": terms,
                    "score": round(float(chunk.score), 4),
                    "reranked": reranked,
                    "updated_at": page.updated_at.isoformat() if page.updated_at else "",
                    "unpublished": False,
                }
            )
            represented_pages.add(page.id)

    # 元数据兜底：未发布页面只按标题/摘要/正文匹配；已发布页面若只有标题命中且没有 RAG 命中也会补一条
    meta_items, _ = store.list_pages(
        db, owner_key, status=status or None, q=q, limit=min(limit * 2, 40), offset=0
    )
    for meta in meta_items:
        if len(items) >= limit:
            break
        page = db.get(KnowledgePage, meta["id"])
        if page is None or page.owner_key != owner_key:
            continue
        if page.status == PageStatus.PUBLISHED.value and page.id in represented_pages:
            continue
        items.append(
            {
                "kind": "metadata",
                "chunk_id": None,
                "page_id": page.id,
                "version_id": page.current_published_version_id or page.pending_version_id,
                "title": page.title,
                "category_path": meta["category_path"],
                "format": page.format,
                "status": page.status,
                "heading_path": "",
                "section_anchor": None,
                "snippet": _metadata_snippet(db, page, q, terms),
                "terms": terms,
                "score": None,
                "reranked": False,
                "updated_at": page.updated_at.isoformat() if page.updated_at else "",
                "unpublished": page.status != PageStatus.PUBLISHED.value,
            }
        )

    mode = "hybrid" if any(item["kind"] == "chunk" for item in items) else "metadata"
    return {
        "query": q,
        "items": items[:limit],
        "total": len(items[:limit]),
        "mode": mode,
        "reranked": reranked,
    }
