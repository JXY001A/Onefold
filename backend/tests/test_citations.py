"""引用解析：有效、无效、全角、去重与快照字段。"""

from app.services.infra.citations import extract_citations


def _chunk(cid: str, page: int = 2) -> dict:
    return {
        "id": cid,
        "chunk_id": f"chunk-{cid}",
        "document_id": "doc-1",
        "filename": "白皮书.pdf",
        "page": page,
        "heading_path": "第2章",
        "text": "这是一段被引用的正文。" * 30,
    }


def test_extract_supports_ascii_and_fullwidth_and_dedupe():
    items = extract_citations("结论[c1]，补充【c2】，重复[c1]，无效[c9]", [_chunk("c1"), _chunk("c2")])
    assert [item["id"] for item in items] == ["c1", "c2", "c9"]
    assert items[0]["valid"] is True
    assert items[1]["valid"] is True
    assert items[2]["valid"] is False


def test_citation_snapshot_is_self_contained_and_snippet_is_clipped():
    item = extract_citations("见[c1]", [_chunk("c1")])[0]
    assert item["filename"] == "白皮书.pdf"
    assert item["page"] == 2
    assert item["heading_path"] == "第2章"
    assert item["chunk_id"] == "chunk-c1"
    assert len(item["snippet"]) <= 200
