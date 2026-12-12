"""Run 级引用登记：自动检索与工具检索共用同一套 cN 编号。"""

from app.rag.retrieve import RetrievedChunk


class CitationRegistry:
    """只增不重地分配编号；同一 chunk 重复出现时复用旧编号。"""

    def __init__(self) -> None:
        self._by_id: dict[str, dict] = {}
        self._by_chunk: dict[str, str] = {}

    def add(self, chunk: RetrievedChunk) -> str:
        if chunk.chunk_id and chunk.chunk_id in self._by_chunk:
            return self._by_chunk[chunk.chunk_id]
        cid = f"c{len(self._by_id) + 1}"
        self._by_id[cid] = {
            "id": cid,
            "chunk_id": chunk.chunk_id,
            "document_id": chunk.document_id,
            "kind": "document",
            "filename": chunk.filename,
            "page": chunk.page,
            "heading_path": chunk.heading_path,
            "scope": chunk.scope,
            "text": chunk.text,
        }
        if chunk.chunk_id:
            self._by_chunk[chunk.chunk_id] = cid
        return cid

    def items(self) -> list[dict]:
        return [dict(item) for item in self._by_id.values()]
