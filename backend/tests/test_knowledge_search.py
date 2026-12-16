"""知识库 RAG 搜索：已发布走 chunk 检索，未发布走元数据兜底。"""

from __future__ import annotations

from sqlalchemy import select

from app.config import settings
from app.db import SessionLocal
from app.models import Chunk
from app.services.knowledge import publish as publish_service
from app.services.knowledge import search as search_service
from app.services.knowledge import store
from tests.test_knowledge_base import _cleanup


def _fake_embed(monkeypatch):
    monkeypatch.setattr("app.services.knowledge.rag_sync.embed_texts", lambda texts: [[0.01] * settings.embed_dim for _ in texts])
    def fail_embed(_texts):
        raise RuntimeError("embedding offline")

    monkeypatch.setattr("app.rag.retrieve.embed_texts", fail_embed)
    monkeypatch.setattr(settings, "rerank_enabled", False)


def test_search_published_page_uses_rag_chunks(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-search"
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            page, version = store.create_page(
                db,
                owner,
                title="检索笔记",
                markdown_content="# 检索笔记\n\n## 词频\n\nBM25 使用词频和逆文档频率计算相关性。",
                summary="搜索测试",
            )
            publish_service.publish_version(db, owner, page.id, version.id)
            draft, _ = store.create_page(
                db, owner, title="草稿排版测试", markdown_content="# 草稿\n\n未发布的排版说明"
            )
            result = search_service.search_knowledge(db, owner, "词频", limit=5)
            chunks = [item for item in result["items"] if item["kind"] == "chunk"]
            assert chunks, result
            hit = chunks[0]
            assert hit["page_id"] == page.id
            assert hit["version_id"] == version.id
            assert hit["title"] == "检索笔记"
            assert "词频" in hit["snippet"]
            assert hit["terms"]
            assert hit["retrieval"] == "keyword"
            assert hit["score_type"] == "keyword"
            assert hit["score"] is not None and hit["score"] > 0
            assert hit["score_raw"] is not None
            assert result["mode"] == "hybrid"
            trace = result["trace"]
            assert trace["path"] == "keyword"
            assert trace["total_ms"] >= 0
            steps = {step["key"]: step for step in trace["steps"]}
            assert steps["lexical"]["skipped"] is False
            assert steps["embedding"]["skipped"] is True
            assert steps["vector"]["skipped"] is True
            assert steps["rerank"]["skipped"] is True
            assert steps["serialize"]["ms"] >= 0
            assert steps["metadata"]["ms"] >= 0
            stats = trace["stats"]
            assert stats["query_terms"] >= 1
            assert stats["lexical_candidates"] >= 1
            assert stats["vector_candidates"] == 0
            assert stats["fused_candidates"] >= 1
            assert stats["chunk_hits"] >= 1
            assert stats["matched_documents"] >= 1
            assert stats["text_chars"] > 0

            # 未发布草稿不会进入 RAG chunk，但仍可按标题/摘要做元数据兜底
            draft_result = search_service.search_knowledge(db, owner, "草稿排版", limit=5)
            assert draft_result["items"]
            draft_hit = draft_result["items"][0]
            assert draft_hit["kind"] == "metadata"
            assert draft_hit["page_id"] == draft.id
            assert draft_hit["unpublished"] is True
            assert draft_hit["retrieval"] == "metadata"
            assert draft_hit["score"] is None
            assert draft_result["trace"]["path"] == "metadata"
            # 只看已发布时不返回草稿
            published_only = search_service.search_knowledge(
                db, owner, "草稿排版", status="published", limit=5
            )
            assert published_only["items"] == []
    finally:
        _cleanup(owner)


def test_search_semantic_fallback_reports_vector_rerank_timing(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-search-semantic"
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            page, version = store.create_page(
                db,
                owner,
                title="语义笔记",
                markdown_content="# 语义笔记\n\n这是一段用于向量兜底召回的长文本内容，确保片段长度超过过滤阈值。",
            )
            publish_service.publish_version(db, owner, page.id, version.id)
            chunk = db.execute(
                select(Chunk).where(Chunk.page_id == page.id, Chunk.kind == "child")
            ).scalars().first()
            monkeypatch.setattr(settings, "rerank_enabled", True)
            monkeypatch.setattr(
                "app.rag.retrieve.embed_texts",
                lambda texts: [[0.02] * settings.embed_dim for _ in texts],
            )
            monkeypatch.setattr(
                "app.rag.retrieve.rerank",
                lambda query, documents, ids, top_n=5, model=None: [(ids[0], 0.876)] if ids else None,
            )
            result = search_service.search_knowledge(db, owner, "zzzunknown", limit=5)
            chunks = [item for item in result["items"] if item["kind"] == "chunk"]
            assert chunks, result
            hit = chunks[0]
            assert hit["chunk_id"] == chunk.id
            assert hit["retrieval"] == "vector"
            assert hit["score_type"] == "rerank"
            assert hit["score"] == 87.6
            trace = result["trace"]
            assert trace["path"] == "semantic"
            steps = {step["key"]: step for step in trace["steps"]}
            assert steps["embedding"]["skipped"] is False
            assert steps["vector"]["skipped"] is False
            assert steps["rerank"]["skipped"] is False
            stats = trace["stats"]
            assert stats["vector_candidates"] >= 1
            assert stats["chunk_hits"] >= 1
            assert stats["matched_documents"] >= 1
            assert stats["text_chars"] > 0
    finally:
        _cleanup(owner)
