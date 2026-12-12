"""引用解析：只允许引用本轮真实注入的 RAG 块。

无效编号保留在结果里并标 valid=false，但不改写模型正文；
快照字段全部来自 chunks，不依赖 documents 表后续是否存活。
"""

import re

# 引用正则，匹配形如 [c1, c2, c3] 或 [c1, c2, c3] 的引用
_CITE = re.compile(r"[\[【]\s*(c\d+(?:\s*[,，]\s*c\d+)*)\s*[\]】]", re.IGNORECASE)
_SPACE = re.compile(r"\s+")
SNIPPET_MAX = 200


def _snippet(text: str) -> str:
    return _SPACE.sub(" ", text or "").strip()[:SNIPPET_MAX]


def extract_citations(text: str, chunks: list[dict]) -> list[dict]:
    """按正文出现顺序返回引用快照；同一编号只保留第一次。"""
    by_id = {str(c.get("id") or "").lower(): c for c in chunks if c.get("id")}
    seen: set[str] = set()
    items: list[dict] = []
    for match in _CITE.finditer(text or ""):
        for raw in re.split(r"[,，]", match.group(1)):
            cid = raw.strip().lower()
            if not cid or cid in seen:
                continue
            seen.add(cid)
            chunk = by_id.get(cid)
            if chunk is None:
                items.append({"id": cid, "kind": "document", "valid": False})
                continue
            items.append(
                {
                    "id": cid,
                    "kind": chunk.get("kind") or "document",
                    "document_id": chunk.get("document_id"),
                    "chunk_id": chunk.get("chunk_id"),
                    "filename": chunk.get("filename") or "",
                    "page": chunk.get("page"),
                    "heading_path": chunk.get("heading_path") or "",
                    "snippet": _snippet(chunk.get("text") or ""),
                    "valid": True,
                }
            )
    return items
