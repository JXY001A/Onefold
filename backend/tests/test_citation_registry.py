"""引用注册表：编号只增不重，同一 chunk 复用旧编号。"""

from app.agent.context.citation_registry import CitationRegistry
from app.rag.retrieve import RetrievedChunk


def _chunk(chunk_id: str, filename: str = "doc.md") -> RetrievedChunk:
    return RetrievedChunk(
        chunk_id=chunk_id,
        document_id=f"doc-{chunk_id}",
        text="正文",
        filename=filename,
        page=1,
        heading_path="第1章",
        kb_id="kb-1",
        scope="personal",
    )


def test_registry_assigns_and_reuses_ids():
    registry = CitationRegistry()

    assert registry.add(_chunk("a")) == "c1"
    assert registry.add(_chunk("b")) == "c2"
    assert registry.add(_chunk("a")) == "c1"
    assert [item["id"] for item in registry.items()] == ["c1", "c2"]
    assert registry.items()[0]["filename"] == "doc.md"
