"""RAG 基础组件测试：解析、分块、分词、RRF 与失败回退。"""

from pathlib import Path

from app.config import settings
from app.rag import embed as rag_embed
from app.rag.tokenizer import tokenize
from app.rag.chunk import chunk_blocks
from app.rag.parse import parse_document
from app.rag.query import Candidate
from app.rag.rrf import rrf_fuse
import app.rag.retrieve as rag_retrieve


def test_markdown_parse_keeps_heading_path(tmp_path: Path):
    path = tmp_path / "design.md"
    path.write_text("# Onefold\n\n## 数据模型\n\n用户和会话分开保存。\n", encoding="utf-8")

    blocks = parse_document(str(path), path.name)

    assert blocks
    assert blocks[-1].heading_path == "Onefold / 数据模型"
    assert "用户和会话" in blocks[-1].text


def test_chunk_blocks_builds_parent_child(tmp_path: Path):
    path = tmp_path / "notes.txt"
    path.write_text("第一段介绍数据库。第二段介绍检索。第三段介绍缓存。", encoding="utf-8")
    blocks = parse_document(str(path), path.name)

    specs = chunk_blocks(blocks, parent_chars=20, child_chars=10)

    parents = [spec for spec in specs if spec.kind == "parent"]
    children = [spec for spec in specs if spec.kind == "child"]
    assert parents and children
    assert all(child.parent_index in {parent.index for parent in parents} for child in children)
    # 中文分词结果应包含可检索词，而不是原始整句
    assert any("数据库" in child.search_text for child in children)


def test_tokenize_uses_search_mode_for_chinese():
    tokens = tokenize("记忆系统检索")
    assert "记忆" in tokens and "系统" in tokens and "检索" in tokens


def test_rrf_fuse_prefers_document_hit_by_both_lists():
    fused = rrf_fuse([["a", "b"], ["b", "c"]], k=60)

    assert fused[0][0] == "b"
    assert dict(fused)["b"] > dict(fused)["a"]


def test_embed_falls_back_to_openrouter(monkeypatch):
    calls: list[str] = []

    def fake_request(batch, url, attempts):
        calls.append(url)
        if len(calls) == 1:
            raise rag_embed.EmbeddingError("primary down")
        return [[0.0] * settings.embed_dim for _ in batch]

    monkeypatch.setattr(rag_embed, "_request", fake_request)
    monkeypatch.setattr(settings, "embed_base_url", "http://primary.invalid")
    vectors = rag_embed.embed_texts(["测试"])

    assert len(vectors) == 1
    assert len(vectors[0]) == settings.embed_dim
    assert calls[0] != calls[1]
    assert "openrouter.ai" in calls[1]


def test_retrieve_drops_all_candidates_below_rerank_threshold(monkeypatch):
    candidate = Candidate(
        id="child-1",
        document_id="doc-1",
        parent_id=None,
        text="无关内容",
        filename="doc.md",
        page=1,
        heading_path="",
        kb_id="public",
        scope="public",
    )

    monkeypatch.setattr(settings, "rerank_enabled", True)
    monkeypatch.setattr(settings, "rag_rerank_min_score", 0.35)
    monkeypatch.setattr(rag_retrieve, "lexical_candidates", lambda *_a, **_k: [candidate])
    monkeypatch.setattr(rag_retrieve, "embed_texts", lambda *_a, **_k: [[0.0]])
    monkeypatch.setattr(rag_retrieve, "vector_candidates", lambda *_a, **_k: [])
    monkeypatch.setattr(rag_retrieve, "rerank", lambda *_a, **_k: [("child-1", 0.1)])

    assert rag_retrieve.retrieve("红烧肉怎么做", "user:test", db=object()) == []


def test_retrieve_returns_empty_when_retrieval_fails(monkeypatch):
    def broken(*_args, **_kwargs):
        raise RuntimeError("schema not migrated")

    monkeypatch.setattr(rag_retrieve, "lexical_candidates", broken)
    result = rag_retrieve.retrieve("问题", "user:test", db=object())
    assert result == []


def test_retrieve_uses_lexical_ts_rank_order_without_bm25(monkeypatch):
    def candidate(cid: str, text: str) -> Candidate:
        return Candidate(
            id=cid,
            document_id="doc-1",
            parent_id=None,
            text=text,
            filename="doc.md",
            page=1,
            heading_path="",
            kb_id="public",
            scope="public",
        )

    candidates = [candidate("child-1", "第一条"), candidate("child-2", "第二条")]
    monkeypatch.setattr(settings, "rag_enabled", True)
    monkeypatch.setattr(settings, "rerank_enabled", False)
    monkeypatch.setattr(rag_retrieve, "lexical_candidates", lambda *_a, **_k: candidates)
    monkeypatch.setattr(rag_retrieve, "embed_texts", lambda *_a, **_k: [[0.0]])
    monkeypatch.setattr(rag_retrieve, "vector_candidates", lambda *_a, **_k: [])
    seen = {}
    real_fuse = rag_retrieve.rrf_fuse

    def spy(lists, k, limit):
        seen["lists"] = lists
        return real_fuse(lists, k=k, limit=limit)

    monkeypatch.setattr(rag_retrieve, "rrf_fuse", spy)
    result = rag_retrieve.retrieve("测试", "user:test", db=object())
    assert seen["lists"][0] == ["child-1", "child-2"]
    assert [item.chunk_id for item in result] == ["child-1", "child-2"]
