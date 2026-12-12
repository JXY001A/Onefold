"""把检索结果转成给上下文/引用共用的 dict 列表。

编号 c1..cN 在这里一次性确定，后续上下文与引用解析都引用同一份快照。
"""

from app.rag.retrieve import retrieve
from .citation_registry import CitationRegistry


def collect_rag_chunks(
    query: str,
    owner_key: str,
    conversation_id: str | None,
    top_k: int,
    enabled: bool,
    registry: CitationRegistry | None = None,
) -> list[dict]:
    if not enabled:
        return []
    registry = registry or CitationRegistry()
    out: list[dict] = []
    for chunk in retrieve(
        query,
        owner_key=owner_key,
        conversation_id=conversation_id,
        top_k=top_k,
    ):
        out.append(
            {
                "id": registry.add(chunk),
                "chunk_id": chunk.chunk_id,
                "document_id": chunk.document_id,
                "kind": "document",
                "filename": chunk.filename,
                "page": chunk.page,
                "heading_path": chunk.heading_path,
                "kb_id": chunk.kb_id,
                "scope": chunk.scope,
                "text": chunk.text,
            }
        )
    return out
