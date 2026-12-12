"""上下文里的 RAG 编号与引用规则。"""

from app.agent.context.context import build_messages


def test_rag_chunks_are_numbered_and_keep_source_metadata():
    messages = build_messages(
        "问题",
        rag_chunks=[
            {
                "id": "c1",
                "scope": "public",
                "filename": "白皮书.pdf",
                "page": 3,
                "heading_path": "第2章",
                "text": "正文",
            }
        ],
    )
    rag_block = next(m["content"] for m in messages if "白皮书.pdf" in m["content"])
    assert "白皮书.pdf p.3" in rag_block
    assert "第2章" in rag_block
    assert "引用规则" in messages[0]["content"]
