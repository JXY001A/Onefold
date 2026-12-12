"""search_knowledge：范围透传、引用编号与工具输出。"""

from types import SimpleNamespace

import pytest

from app.agent import knowledge_tool
from app.agent.citation_registry import CitationRegistry
from app.agent.tools import ToolContext, ToolScope, execute, specs_for
from app.config import settings
from app.rag.retrieve import RetrievedChunk
from app.services.infra.citations import extract_citations


def _chunk(chunk_id: str = "chunk-1", filename: str = "白皮书.pdf") -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=chunk_id,
        document_id="doc-1",
        text="被引用的正文",
        filename=filename,
        page=2,
        heading_path="第1章",
        kb_id="kb-1",
        scope="personal",
    )


def _scope(registry: CitationRegistry | None = None):
    return SimpleNamespace(
        owner_key="user:u1",
        conversation_id="conv-1",
        citations=registry or CitationRegistry(),
    )


@pytest.mark.asyncio
async def test_search_knowledge_registers_citations(monkeypatch):
    registry = CitationRegistry()
    monkeypatch.setattr(knowledge_tool, "retrieve", lambda *a, **k: [_chunk()])

    text, summary, ok, error, data = await knowledge_tool.run_search_knowledge(
        {"query": "检索"}, _scope(registry)
    )

    assert ok is True and error is None
    assert "[c1" in text
    assert data["kind"] == "search" and data["items"][0]["id"] == "c1"
    assert "找到 1 个" in summary
    cited = extract_citations("结论[c1]", registry.items())
    assert cited[0]["valid"] is True
    assert cited[0]["filename"] == "白皮书.pdf"


@pytest.mark.asyncio
async def test_search_knowledge_forwards_scope_and_clamps(monkeypatch):
    captured: dict = {}

    def fake_retrieve(*_args, **kwargs):
        captured.update(kwargs)
        return []

    monkeypatch.setattr(knowledge_tool, "retrieve", fake_retrieve)
    text, _summary, ok, _error, data = await knowledge_tool.run_search_knowledge(
        {"query": "检索", "top_k": 99, "document_ids": ["d1"], "kb_ids": ["k1"]},
        _scope(),
    )

    assert ok is True and "没有找到" in text and data["items"] == []
    assert captured["owner_key"] == "user:u1"
    assert captured["conversation_id"] == "conv-1"
    assert captured["top_k"] == knowledge_tool.MAX_TOP_K
    assert captured["document_ids"] == ["d1"]
    assert captured["kb_ids"] == ["k1"]


@pytest.mark.asyncio
async def test_search_knowledge_rejects_missing_scope_and_empty_query(monkeypatch):
    called = {"count": 0}

    def fake_retrieve(*_args, **_kwargs):
        called["count"] += 1
        return []

    monkeypatch.setattr(knowledge_tool, "retrieve", fake_retrieve)
    _, _, ok, error, _ = await knowledge_tool.run_search_knowledge({"query": "x"}, None)
    assert ok is False and error == "knowledge_scope_missing"

    _, _, ok, error, _ = await knowledge_tool.run_search_knowledge({"query": " "}, _scope())
    assert ok is False and error == "knowledge_query_empty"
    assert called["count"] == 0


def test_tool_specs_include_knowledge_when_rag_enabled(monkeypatch):
    monkeypatch.setattr(settings, "rag_enabled", True)
    names = [spec["function"]["name"] for spec in specs_for(("web_search",))]
    assert knowledge_tool.KNOWLEDGE_TOOL in names
    assert "todo_write" in names


@pytest.mark.asyncio
async def test_execute_routes_knowledge_tool_with_scope(monkeypatch):
    monkeypatch.setattr(knowledge_tool, "retrieve", lambda *a, **k: [_chunk("chunk-9")])
    registry = CitationRegistry()
    result = await execute(
        knowledge_tool.KNOWLEDGE_TOOL,
        '{"query":"检索"}',
        ToolContext(
            run_id="run-1",
            query="问题",
            step=1,
            scope=ToolScope("user:u1", "conv-1", registry),
        ),
        "call-1",
    )
    assert result.ok is True
    assert result.data["items"][0]["id"] == "c1"
    assert registry.items()[0]["chunk_id"] == "chunk-9"


