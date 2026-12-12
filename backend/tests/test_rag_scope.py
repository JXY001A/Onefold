"""检索范围：模型指定的文档/知识库 ID 不能越过可见性。"""

from uuid import uuid4

from sqlalchemy import delete

import app.rag.retrieve as rag_retrieve
from app.config import settings
from app.db import SessionLocal
from app.models import Chunk, Document, KnowledgeBase


def test_document_ids_cannot_expand_visible_scope(monkeypatch):
    suffix = uuid4().hex[:8]
    owner_a = f"user:scope-a-{suffix}"
    owner_b = f"user:scope-b-{suffix}"
    kb_a, kb_b = str(uuid4()), str(uuid4())
    doc_a, doc_b = str(uuid4()), str(uuid4())
    chunk_a, chunk_b = str(uuid4()), str(uuid4())

    monkeypatch.setattr(settings, "rag_enabled", True)
    monkeypatch.setattr(settings, "rerank_enabled", False)

    def broken_embed(*_args, **_kwargs):
        raise RuntimeError("no embedding")

    # 只走词法，避免测试依赖 embedding 服务
    monkeypatch.setattr(rag_retrieve, "embed_texts", broken_embed)

    with SessionLocal() as db:
        try:
            db.add_all([
                KnowledgeBase(id=kb_a, kind="personal", name="A", owner_key=owner_a),
                KnowledgeBase(id=kb_b, kind="personal", name="B", owner_key=owner_b),
                Document(
                    id=doc_a, kb_id=kb_a, owner_key=owner_a, filename="a.md",
                    path="/tmp/a.md", size=1, kind="personal", status="ready",
                ),
                Document(
                    id=doc_b, kb_id=kb_b, owner_key=owner_b, filename="b.md",
                    path="/tmp/b.md", size=1, kind="personal", status="ready",
                ),
                Chunk(
                    id=chunk_a, document_id=doc_a, owner_key=owner_a, kind="child",
                    text="机密资料 alpha", search_text="机密 资料 alpha", page=1,
                ),
                Chunk(
                    id=chunk_b, document_id=doc_b, owner_key=owner_b, kind="child",
                    text="机密资料 beta", search_text="机密 资料 beta", page=1,
                ),
            ])
            db.commit()

            own = rag_retrieve.retrieve("机密", owner_a)
            assert [item.filename for item in own] == ["a.md"]

            cross_doc = rag_retrieve.retrieve("机密", owner_a, document_ids=[doc_b])
            assert cross_doc == []

            cross_kb = rag_retrieve.retrieve("机密", owner_a, kb_ids=[kb_b])
            assert cross_kb == []
        finally:
            db.execute(delete(Chunk).where(Chunk.id.in_([chunk_a, chunk_b])))
            db.execute(delete(Document).where(Document.id.in_([doc_a, doc_b])))
            db.execute(delete(KnowledgeBase).where(KnowledgeBase.id.in_([kb_a, kb_b])))
            db.commit()
