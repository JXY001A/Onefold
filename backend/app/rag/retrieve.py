"""文档混合检索：词法 + 向量 + RRF + 可选 rerank。"""

from dataclasses import dataclass
import logging
import time

from sqlalchemy.orm import Session

from ..config import settings
from ..db import SessionLocal
from .embed import embed_texts
from .query import Candidate, lexical_candidates, load_parents, vector_candidates
from .rerank import rerank
from .rrf import rrf_fuse

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class RetrievedChunk:
    chunk_id: str
    document_id: str
    text: str
    filename: str = ""
    page: int | None = None
    heading_path: str = ""
    kb_id: str = ""
    scope: str = "personal"
    score: float = 0.0
    parent_id: str | None = None
    page_id: str | None = None
    version_id: str | None = None
    section_anchor: str | None = None
    source_kind: str = "upload"
    matched_keyword: bool = False
    matched_vector: bool = False
    lexical_score: float | None = None
    vector_score: float | None = None
    rerank_score: float | None = None


def _rerank_ids(query: str, candidates: list[Candidate], limit: int) -> list[tuple[str, float]]:
    """rerank 失败返回空列表，调用方继续使用 RRF。"""
    ranked = rerank(
        query,
        [c.text for c in candidates],
        [c.id for c in candidates],
        top_n=limit,
    )
    return ranked or []


def _expand(
    candidates: list[Candidate],
    rank_scores: dict[str, float],
    parent_map: dict,
    top_k: int,
) -> list[RetrievedChunk]:
    """命中 child 后返回 parent 文本；同一 parent 只保留一次。"""
    out: list[RetrievedChunk] = []
    seen: set[str] = set()
    for candidate in candidates:
        parent = parent_map.get(candidate.parent_id or "")
        key = parent.id if parent else candidate.id
        if key in seen:
            continue
        seen.add(key)
        text = (parent.text if parent else candidate.text) or candidate.text
        out.append(
            RetrievedChunk(
                chunk_id=candidate.id,
                document_id=candidate.document_id,
                text=text,
                filename=candidate.filename,
                page=candidate.page,
                heading_path=candidate.heading_path,
                kb_id=candidate.kb_id,
                scope=candidate.scope,
                score=rank_scores.get(candidate.id, candidate.score),
                parent_id=parent.id if parent else candidate.parent_id,
                page_id=candidate.page_id,
                version_id=candidate.version_id,
                section_anchor=candidate.section_anchor,
            )
        )
        if len(out) >= top_k:
            break
    return out


def retrieve(
    query: str,
    owner_key: str,
    conversation_id: str | None = None,
    top_k: int | None = None,
    db: Session | None = None,
    document_ids: list[str] | None = None,
    kb_ids: list[str] | None = None,
    allow_public: bool | None = None,
) -> list[RetrievedChunk]:
    """检索文档片段；任何外部依赖失败都退化为可用的部分结果。"""
    if not settings.rag_enabled or not query.strip() or not owner_key:
        return []
    top_k = max(1, top_k or settings.rag_top_k)
    own_session = db is None
    db = db or SessionLocal()
    try:
        # TODO: 稀疏检索：词法优先级高于向量
        lexical = lexical_candidates(
            db,
            query,
            owner_key,
            conversation_id,
            settings.rag_lexical_candidates,
            document_ids=document_ids,
            kb_ids=kb_ids,
            allow_public=allow_public,
        )
        vector: list[Candidate] = []
        try:
            #TODO: 稠密检索
            vector = vector_candidates(
                db,
                embed_texts([query])[0],
                owner_key,
                conversation_id,
                settings.rag_vector_top,
                settings.rag_vector_max_distance,
                document_ids=document_ids,
                kb_ids=kb_ids,
                allow_public=allow_public,
            )
        except Exception:
            # 查询 embedding 失败时只用词法，不让聊天整体失败
            vector = []

        if not lexical and not vector:
            return []

        by_id = {candidate.id: candidate for candidate in lexical + vector}
        # 词法候选已按 SQL ts_rank_cd 排序，直接作为 RRF 名次输入
        lexical_ids = [candidate.id for candidate in lexical]
        vector_ids = [candidate.id for candidate in vector]
        fused = rrf_fuse(
            [lexical_ids, vector_ids],
            k=settings.rag_rrf_k,
            limit=max(top_k * 4, 20),
        )
        ordered = [by_id[item_id] for item_id, _ in fused if item_id in by_id]
        scores = {item_id: score for item_id, score in fused}

        # rerank 只对融合后的前 20 条做，失败就保持 RRF 顺序
        if settings.rerank_enabled and ordered:
            reranked = _rerank_ids(query, ordered[:20], top_k)
            if reranked:
                # rerank 是最终相关度判断：低于阈值的候选不再注入 RAG
                rerank_scores = {
                    item_id: score
                    for item_id, score in reranked
                    if score >= settings.rag_rerank_min_score
                }
                if not rerank_scores:
                    return []
                ordered = [item for item in ordered if item.id in rerank_scores]
                ordered.sort(key=lambda item: rerank_scores[item.id], reverse=True)
                # scores 原本只有 RRF 融合分；用 rerank 分覆盖被保留的候选，
                # 下游 _expand 会把它写进 RetrievedChunk。
                scores.update(rerank_scores)

        parent_map = load_parents(
            db, [item.parent_id for item in ordered if item.parent_id]
        )
        return _expand(ordered, scores, parent_map, top_k)
    except Exception:
        # RAG 是聊天增强，不是主链路：数据库/扩展异常时退化为“无参考资料”
        logger.exception("rag retrieve failed: owner=%s", owner_key)
        return []
    finally:
        if own_session:
            db.close()


def retrieve_chunks(
    query: str,
    owner_key: str,
    *,
    top_k: int | None = None,
    db: Session | None = None,
    source_kind: str | None = None,
    allow_public: bool | None = None,
    any_terms: bool = False,
    require_terms: list[str] | None = None,
    prefer_lexical: bool = False,
    lexical_only: bool = False,
    query_tokens: list[str] | None = None,
    use_rerank: bool = True,
    semantic_fallback: bool = False,
    min_text_chars: int = 0,
    rerank_min_score: float | None = None,
    timings: dict | None = None,
    stats: dict | None = None,
) -> tuple[list[RetrievedChunk], bool]:
    """返回 child 级粗排/精排结果（不展开父块），供知识库搜索等需要片段定位的场景。

    返回 (chunks, reranked)。reranked=False 表示 rerank 未启用或失败，分数为 RRF 分。
    timings 传入 dict 时会写入各阶段耗时（毫秒）与跳过标记，供搜索效率展示。
    stats 传入 dict 时会写入候选、融合与返回数量，供召回统计展示。
    """
    if stats is not None:
        stats.clear()
        stats.update(
            {
                "lexical_candidates": 0,
                "vector_candidates": 0,
                "fused_candidates": 0,
                "returned_chunks": 0,
            }
        )
    if timings is not None:
        timings.clear()
        timings.update(
            {
                "lexical_ms": 0.0,
                "embedding_ms": 0.0,
                "vector_ms": 0.0,
                "fuse_ms": 0.0,
                "rerank_ms": 0.0,
                "vector_skipped": False,
                "rerank_skipped": False,
            }
        )
    if not settings.rag_enabled or not query.strip() or not owner_key:
        return [], False
    top_k = max(1, top_k or settings.rag_top_k)
    own_session = db is None
    db = db or SessionLocal()
    try:
        def matches_required(candidate: Candidate) -> bool:
            if not require_terms:
                return True
            haystack = f"{candidate.heading_path or ''} {candidate.text or ''}".lower()
            return any(term.lower() in haystack for term in require_terms)

        lexical_start = time.perf_counter()
        lexical = lexical_candidates(
            db,
            query,
            owner_key,
            None,
            settings.rag_lexical_candidates,
            source_kind=source_kind,
            any_terms=any_terms,
            query_tokens=query_tokens,
            allow_public=allow_public,
        )
        lexical = [candidate for candidate in lexical if matches_required(candidate)]
        if timings is not None:
            timings["lexical_ms"] = round((time.perf_counter() - lexical_start) * 1000, 2)

        vector: list[Candidate] = []
        # 词法已经命中时不再请求 embedding / rerank，搜索框关键词查询保持即时响应
        skip_vector = lexical_only or (prefer_lexical and bool(lexical))
        if timings is not None:
            timings["vector_skipped"] = skip_vector
        if not skip_vector:
            embed_start = time.perf_counter()
            query_vector: list[float] | None = None
            try:
                query_vector = embed_texts([query])[0]
            except Exception:
                query_vector = None
            finally:
                if timings is not None:
                    timings["embedding_ms"] = round((time.perf_counter() - embed_start) * 1000, 2)
            if query_vector is not None:
                vector_start = time.perf_counter()
                try:
                    vector = vector_candidates(
                        db,
                        query_vector,
                        owner_key,
                        None,
                        settings.rag_vector_top,
                        settings.rag_vector_max_distance,
                        source_kind=source_kind,
                        allow_public=allow_public,
                    )
                    # 语义兜底（词法 0 命中）允许同义词命中，不强制包含查询原词
                    if not (semantic_fallback and not lexical):
                        vector = [candidate for candidate in vector if matches_required(candidate)]
                except Exception:
                    vector = []
                finally:
                    if timings is not None:
                        timings["vector_ms"] = round((time.perf_counter() - vector_start) * 1000, 2)
        if min_text_chars:
            lexical = [c for c in lexical if len((c.text or "").strip()) >= min_text_chars]
            vector = [c for c in vector if len((c.text or "").strip()) >= min_text_chars]
        if stats is not None:
            stats["lexical_candidates"] = len(lexical)
            stats["vector_candidates"] = len(vector)
        if not lexical and not vector:
            return [], False

        fuse_start = time.perf_counter()
        by_id = {candidate.id: candidate for candidate in lexical + vector}
        # 词法候选已按 SQL ts_rank_cd 排序，直接作为 RRF 名次输入
        lexical_ids = [candidate.id for candidate in lexical]
        vector_ids = [candidate.id for candidate in vector]
        lexical_id_set = set(lexical_ids)
        vector_id_set = set(vector_ids)
        lexical_scores = {candidate.id: candidate.score for candidate in lexical}
        vector_scores = {candidate.id: candidate.score for candidate in vector}
        fused = rrf_fuse(
            [lexical_ids, vector_ids],
            k=settings.rag_rrf_k,
            limit=max(top_k * 4, 20),
        )
        ordered = [by_id[item_id] for item_id, _ in fused if item_id in by_id]
        scores = {item_id: score for item_id, score in fused}
        if stats is not None:
            stats["fused_candidates"] = len(ordered)
        if timings is not None:
            timings["fuse_ms"] = round((time.perf_counter() - fuse_start) * 1000, 2)

        reranked_ok = False
        rerank_map: dict[str, float] = {}
        should_rerank = use_rerank and settings.rerank_enabled and bool(ordered)
        if timings is not None:
            timings["rerank_skipped"] = not should_rerank
        if should_rerank:
            rerank_start = time.perf_counter()
            # 搜索结果只需要少量候选参与 rerank，避免全量重排拖慢响应
            reranked = _rerank_ids(query, ordered[:8], top_k)
            if timings is not None:
                timings["rerank_ms"] = round((time.perf_counter() - rerank_start) * 1000, 2)
            if reranked:
                threshold = settings.rag_rerank_min_score if rerank_min_score is None else rerank_min_score
                rerank_scores = {
                    item_id: score
                    for item_id, score in reranked
                    if score >= threshold
                }
                if not rerank_scores:
                    return [], True
                rerank_map = rerank_scores
                ordered = [item for item in ordered if item.id in rerank_scores]
                ordered.sort(key=lambda item: rerank_scores[item.id], reverse=True)
                scores.update(rerank_scores)
                reranked_ok = True

        out: list[RetrievedChunk] = []
        seen: set[str] = set()
        for candidate in ordered:
            if candidate.id in seen:
                continue
            seen.add(candidate.id)
            out.append(
                RetrievedChunk(
                    chunk_id=candidate.id,
                    document_id=candidate.document_id,
                    text=candidate.text,
                    filename=candidate.filename,
                    page=candidate.page,
                    heading_path=candidate.heading_path,
                    kb_id=candidate.kb_id,
                    scope=candidate.scope,
                    score=scores.get(candidate.id, candidate.score),
                    parent_id=candidate.parent_id,
                    page_id=candidate.page_id,
                    version_id=candidate.version_id,
                    section_anchor=candidate.section_anchor,
                    matched_keyword=candidate.id in lexical_id_set,
                    matched_vector=candidate.id in vector_id_set,
                    lexical_score=lexical_scores.get(candidate.id),
                    vector_score=vector_scores.get(candidate.id),
                    rerank_score=rerank_map.get(candidate.id),
                )
            )
            if len(out) >= top_k:
                break
        if stats is not None:
            stats["returned_chunks"] = len(out)
        return out, reranked_ok
    except Exception:
        logger.exception("rag retrieve_chunks failed: owner=%s", owner_key)
        return [], False
    finally:
        if own_session:
            db.close()
