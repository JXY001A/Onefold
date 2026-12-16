"""知识库搜索：已发布页面走 RAG chunk 检索，未发布内容保留元数据兜底。"""

from __future__ import annotations

import re
import time

import jieba
from sqlalchemy.orm import Session

from ...config import settings
from ...knowledge_status import PageStatus
from ...models import KnowledgePage, KnowledgePageVersion
from ...rag.retrieve import retrieve_chunks
from ..documents.knowledge_access import PUBLIC_OWNER_KEY
from . import store
from .errors import KnowledgeError

VALID_STATUSES = {"inbox", "draft", "published", "archived"}
VALID_SCOPES = {"personal", "public", "all"}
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


def _chunk_retrieval_meta(chunk) -> tuple[str, float | None, str | None, float | None]:
    """返回 (检索方式, 0-100 展示分, 分数类型, 原始分)。"""
    if chunk.matched_keyword and chunk.matched_vector:
        retrieval = "hybrid"
    elif chunk.matched_vector:
        retrieval = "vector"
    else:
        retrieval = "keyword"

    if chunk.rerank_score is not None:
        raw = float(chunk.rerank_score)
        return retrieval, round(max(0.0, min(1.0, raw)) * 100, 1), "rerank", raw
    if retrieval == "vector":
        raw = float(chunk.vector_score or 0.0)
        return retrieval, round(max(0.0, min(1.0, raw)) * 100, 1), "vector", raw
    if retrieval == "hybrid":
        values = [v for v in (chunk.lexical_score, chunk.vector_score) if v is not None]
        raw = float(max(values)) if values else 0.0
        return retrieval, round(max(0.0, min(1.0, raw)) * 100, 1), "hybrid", raw
    raw = float(chunk.lexical_score or 0.0)
    return retrieval, round(max(0.0, min(1.0, raw)) * 100, 1), "keyword", raw


def _merge_retrieve_timings(parts: list[dict]) -> dict:
    merged = {
        "lexical_ms": 0.0,
        "embedding_ms": 0.0,
        "vector_ms": 0.0,
        "fuse_ms": 0.0,
        "rerank_ms": 0.0,
        "vector_skipped": True,
        "rerank_skipped": True,
    }
    for part in parts:
        if not part:
            continue
        for key in ("lexical_ms", "embedding_ms", "vector_ms", "fuse_ms", "rerank_ms"):
            merged[key] = round(merged[key] + float(part.get(key) or 0.0), 2)
        merged["vector_skipped"] = merged["vector_skipped"] and bool(part.get("vector_skipped", True))
        merged["rerank_skipped"] = merged["rerank_skipped"] and bool(part.get("rerank_skipped", True))
    return merged


def _merge_retrieve_stats(parts: list[dict]) -> dict:
    merged = {
        "lexical_candidates": 0,
        "vector_candidates": 0,
        "fused_candidates": 0,
        "returned_chunks": 0,
    }
    for part in parts:
        if not part:
            continue
        for key in merged:
            merged[key] = max(merged[key], int(part.get(key) or 0))
    return merged


def _build_trace(
    *,
    path: str,
    total_ms: float,
    tokenize_ms: float,
    retrieve_timings: dict,
    retrieval_attempted: bool,
    serialize_ms: float,
    metadata_ms: float,
    stats: dict | None = None,
) -> dict:
    retrieval_skipped = not retrieval_attempted
    vector_skipped = retrieval_skipped or bool(retrieve_timings.get("vector_skipped", True))
    rerank_skipped = retrieval_skipped or bool(retrieve_timings.get("rerank_skipped", True))
    steps = [
        {"key": "tokenize", "label": "分词", "ms": round(tokenize_ms, 2), "skipped": False},
        {
            "key": "lexical",
            "label": "关键词召回",
            "ms": round(float(retrieve_timings.get("lexical_ms", 0.0)), 2),
            "skipped": retrieval_skipped,
        },
        {
            "key": "embedding",
            "label": "查询向量化",
            "ms": round(float(retrieve_timings.get("embedding_ms", 0.0)), 2),
            "skipped": vector_skipped,
        },
        {
            "key": "vector",
            "label": "向量召回",
            "ms": round(float(retrieve_timings.get("vector_ms", 0.0)), 2),
            "skipped": vector_skipped,
        },
        {
            "key": "fuse",
            "label": "RRF 融合",
            "ms": round(float(retrieve_timings.get("fuse_ms", 0.0)), 2),
            "skipped": retrieval_skipped,
        },
        {
            "key": "rerank",
            "label": "精排",
            "ms": round(float(retrieve_timings.get("rerank_ms", 0.0)), 2),
            "skipped": rerank_skipped,
        },
        {"key": "serialize", "label": "结果整理", "ms": round(serialize_ms, 2), "skipped": False},
        {"key": "metadata", "label": "元数据兜底", "ms": round(metadata_ms, 2), "skipped": False},
    ]
    return {
        "path": path,
        "total_ms": round(total_ms, 2),
        "steps": steps,
        "stats": stats or {},
    }


def _merge_scope_results(personal: dict, public: dict, limit: int) -> dict:
    items: list[dict] = []
    seen: set[tuple[str, str]] = set()
    for item in [*personal["items"], *public["items"]]:
        key = (str(item.get("kind")), str(item.get("chunk_id") or item["page_id"]))
        if key in seen:
            continue
        seen.add(key)
        items.append(item)
        if len(items) >= limit:
            break
    step_map: dict[str, dict] = {}
    for source in (personal["trace"], public["trace"]):
        for step in source["steps"]:
            current = step_map.setdefault(
                step["key"],
                {
                    "key": step["key"],
                    "label": step["label"],
                    "ms": 0.0,
                    "skipped": True,
                },
            )
            current["ms"] = round(current["ms"] + float(step.get("ms") or 0.0), 2)
            current["skipped"] = current["skipped"] and bool(step.get("skipped"))
    stats = {
        "query_terms": max(
            personal["trace"]["stats"]["query_terms"],
            public["trace"]["stats"]["query_terms"],
        ),
        "lexical_candidates": max(
            personal["trace"]["stats"]["lexical_candidates"],
            public["trace"]["stats"]["lexical_candidates"],
        ),
        "vector_candidates": max(
            personal["trace"]["stats"]["vector_candidates"],
            public["trace"]["stats"]["vector_candidates"],
        ),
        "fused_candidates": max(
            personal["trace"]["stats"]["fused_candidates"],
            public["trace"]["stats"]["fused_candidates"],
        ),
        "chunk_hits": sum(1 for item in items if item["kind"] == "chunk"),
        "metadata_hits": sum(1 for item in items if item["kind"] == "metadata"),
        "matched_documents": len({item["page_id"] for item in items}),
        "text_chars": sum(len(item.get("snippet") or "") for item in items),
    }
    trace = {
        "path": "all",
        "total_ms": round(
            float(personal["trace"]["total_ms"]) + float(public["trace"]["total_ms"]),
            2,
        ),
        "steps": list(step_map.values()),
        "stats": stats,
    }
    return {
        "query": personal["query"],
        "items": items,
        "total": len(items),
        "mode": "hybrid" if any(item["kind"] == "chunk" for item in items) else "metadata",
        "reranked": bool(personal["reranked"] or public["reranked"]),
        "scope": "all",
        "trace": trace,
    }


def search_knowledge(
    db: Session,
    owner_key: str,
    query: str,
    *,
    status: str | None = None,
    limit: int = 12,
    scope: str = "personal",
) -> dict:
    if scope not in VALID_SCOPES:
        raise KnowledgeError("非法搜索范围")
    if scope == "all":
        personal = search_knowledge(
            db, owner_key, query, status=status, limit=limit, scope="personal"
        )
        public = search_knowledge(
            db, owner_key, query, status=status, limit=limit, scope="public"
        )
        return _merge_scope_results(personal, public, max(1, min(limit, 30)))

    target_owner = PUBLIC_OWNER_KEY if scope == "public" else owner_key
    allow_public = scope == "public"
    total_start = time.perf_counter()
    q = (query or "").strip()[:200]
    if not q:
        return {
            "query": "",
            "items": [],
            "total": 0,
            "mode": "empty",
            "reranked": False,
            "scope": scope,
            "trace": {
                "path": "empty",
                "total_ms": 0.0,
                "steps": [],
                "stats": {
                    "query_terms": 0,
                    "lexical_candidates": 0,
                    "vector_candidates": 0,
                    "fused_candidates": 0,
                    "chunk_hits": 0,
                    "metadata_hits": 0,
                    "matched_documents": 0,
                    "text_chars": 0,
                },
            },
        }
    if status and status not in VALID_STATUSES:
        raise KnowledgeError("非法状态筛选")
    limit = max(1, min(limit, 30))
    tokenize_start = time.perf_counter()
    terms = _terms(q)
    tokenize_ms = (time.perf_counter() - tokenize_start) * 1000
    items: list[dict] = []
    represented_pages: set[str] = set()
    reranked = False
    semantic_used = False
    retrieval_attempted = status in (None, "", "published")
    retrieve_timings = _merge_retrieve_timings([])
    retrieval_stats = _merge_retrieve_stats([])
    serialize_ms = 0.0
    chunk_text_chars = 0
    metadata_text_chars = 0

    # 已发布知识页走 RAG chunk 检索；草稿/待确认/归档不进入 RAG，由下面的元数据兜底
    if retrieval_attempted:
        common = {
            "top_k": min(limit * 2, 30),
            "db": db,
            "source_kind": "knowledge_page",
            "allow_public": allow_public,
            "any_terms": True,
            "query_tokens": terms,
        }
        # 1) 关键词查询：只走词法 ts_rank_cd，跳过 embedding/vector/rerank，保持即时响应
        keyword_timings: dict = {}
        keyword_stats: dict = {}
        chunks, reranked = retrieve_chunks(
            q,
            target_owner,
            require_terms=terms,
            prefer_lexical=True,
            lexical_only=True,
            use_rerank=False,
            min_text_chars=12,
            timings=keyword_timings,
            stats=keyword_stats,
            **common,
        )
        timing_parts = [keyword_timings]
        stat_parts = [keyword_stats]
        # 2) 语义兜底：词法 0 命中时才请求 embedding+向量+rerank（放宽关键词校验，过滤短碎片）
        if not chunks:
            semantic_used = True
            semantic_timings: dict = {}
            semantic_stats: dict = {}
            chunks, reranked = retrieve_chunks(
                q,
                target_owner,
                require_terms=None,
                prefer_lexical=False,
                use_rerank=True,
                semantic_fallback=True,
                min_text_chars=16,
                rerank_min_score=max(settings.rag_rerank_min_score, 0.45),
                timings=semantic_timings,
                stats=semantic_stats,
                **common,
            )
            timing_parts.append(semantic_timings)
            stat_parts.append(semantic_stats)
        retrieve_timings = _merge_retrieve_timings(timing_parts)
        retrieval_stats = _merge_retrieve_stats(stat_parts)

        serialize_start = time.perf_counter()
        page_ids = {chunk.page_id for chunk in chunks if chunk.page_id}
        page_rows = (
            db.query(KnowledgePage)
            .filter(KnowledgePage.owner_key == target_owner, KnowledgePage.id.in_(page_ids))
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
            retrieval, display_score, score_type, score_raw = _chunk_retrieval_meta(chunk)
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
                    "score": display_score,
                    "score_type": score_type,
                    "score_raw": round(score_raw, 4) if score_raw is not None else None,
                    "retrieval": retrieval,
                    "reranked": reranked,
                    "updated_at": page.updated_at.isoformat() if page.updated_at else "",
                    "unpublished": False,
                    "scope": scope,
                    "readonly": scope == "public",
                }
            )
            chunk_text_chars += len(chunk.text or "")
            represented_pages.add(page.id)
        serialize_ms = (time.perf_counter() - serialize_start) * 1000

    # 元数据兜底：未发布页面只按标题/摘要/正文匹配；已发布页面若只有标题命中且没有 RAG 命中也会补一条
    metadata_start = time.perf_counter()
    meta_items, _ = store.list_pages(
        db, target_owner, status=status or None, q=q, limit=min(limit * 2, 40), offset=0
    )
    for meta in meta_items:
        if len(items) >= limit:
            break
        page = db.get(KnowledgePage, meta["id"])
        if page is None or page.owner_key != target_owner:
            continue
        if page.status == PageStatus.PUBLISHED.value and page.id in represented_pages:
            continue
        snippet = _metadata_snippet(db, page, q, terms)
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
                "snippet": snippet,
                "terms": terms,
                "score": None,
                "score_type": None,
                "score_raw": None,
                "retrieval": "metadata",
                "reranked": False,
                "updated_at": page.updated_at.isoformat() if page.updated_at else "",
                "unpublished": page.status != PageStatus.PUBLISHED.value,
                "scope": scope,
                "readonly": scope == "public",
            }
        )
        metadata_text_chars += len(snippet or "")
    metadata_ms = (time.perf_counter() - metadata_start) * 1000

    final_items = items[:limit]
    chunk_hits = sum(1 for item in final_items if item["kind"] == "chunk")
    metadata_hits = sum(1 for item in final_items if item["kind"] == "metadata")
    mode = "hybrid" if chunk_hits else "metadata"
    if chunk_hits:
        path = "semantic" if semantic_used else "keyword"
    elif final_items:
        path = "metadata"
    else:
        path = "empty"
    total_ms = (time.perf_counter() - total_start) * 1000
    recall_stats = {
        "query_terms": len(terms),
        "lexical_candidates": retrieval_stats["lexical_candidates"],
        "vector_candidates": retrieval_stats["vector_candidates"],
        "fused_candidates": retrieval_stats["fused_candidates"],
        "chunk_hits": chunk_hits,
        "metadata_hits": metadata_hits,
        "matched_documents": len({item["page_id"] for item in final_items}),
        "text_chars": chunk_text_chars + metadata_text_chars,
    }
    return {
        "query": q,
        "items": final_items,
        "total": len(final_items),
        "mode": mode,
        "reranked": reranked,
        "scope": scope,
        "trace": _build_trace(
            path=path,
            total_ms=total_ms,
            tokenize_ms=tokenize_ms,
            retrieve_timings=retrieve_timings,
            retrieval_attempted=retrieval_attempted,
            serialize_ms=serialize_ms,
            metadata_ms=metadata_ms,
            stats=recall_stats,
        ),
    }
