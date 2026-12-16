"""个人知识库导入：Markdown、HTML 单页、zip 专题包与人工确认新建分类。"""

from __future__ import annotations

import io
import zipfile

from sqlalchemy import select

from app.db import SessionLocal
from app.config import settings
from app.knowledge_status import VersionStatus
from app.models import KnowledgeCategory, KnowledgePage
from app.services.knowledge import imports as import_service
from app.services.knowledge import store
from app.services.knowledge.errors import KnowledgeError
from tests.test_knowledge_base import _cleanup


def _zip(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        for name, content in files.items():
            zf.writestr(name, content)
    return buf.getvalue()


def _fake_embed(monkeypatch):
    monkeypatch.setattr("app.services.knowledge.rag_sync.embed_texts", lambda texts: [[0.01] * settings.embed_dim for _ in texts])


def test_import_markdown_and_html_single(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-import1"
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            md = "---\ntitle: 线性代数笔记\ntags: [数学, 矩阵]\nsummary: 一句话摘要\n---\n# 线性代数笔记\n\n矩阵乘法与特征值。"
            batch = import_service.parse_import(db, owner, filename="notes.md", data=md.encode())
            data = import_service.serialize_import(batch)
            candidate = data["candidates"][0]
            assert data["status"] == "preview_ready"
            assert candidate["title"] == "线性代数笔记"
            assert candidate["tags"] == ["数学", "矩阵"]
            assert candidate["category_suggestion"]["requires_confirmation"] is True
            assert db.execute(select(KnowledgePage).where(KnowledgePage.owner_key == owner)).scalars().all() == []

            result = import_service.commit_import(
                db,
                owner,
                batch.id,
                items=[{"index": 0, "new_category_name": "数学"}],
            )
            page_id = result["pages"][0]["id"]
            page = db.get(KnowledgePage, page_id)
            assert page.status == "published"
            assert page.format == "markdown"
            cat = db.get(KnowledgeCategory, page.category_id)
            assert cat is not None and cat.name == "数学"
            assert result["import"]["created_pages"][0]["published"] is True
            assert not result["pages"][0].get("pending")
            published = store.get_version(db, owner, page.id, page.current_published_version_id)
            assert published.status == VersionStatus.PUBLISHED.value

            html = "<html><head><title>回退标题</title></head><body><h1>交互图解</h1><p>正文内容</p></body></html>"
            hbatch = import_service.parse_import(db, owner, filename="demo.html", data=html.encode())
            hdata = import_service.serialize_import(hbatch)
            hc = hdata["candidates"][0]
            assert hc["format"] == "html" and hc["html_entry_path"] == "index.html"
            assert hc["title"] == "交互图解"
            assert hdata["bundle_id"]
            hres = import_service.commit_import(db, owner, hbatch.id)
            hp = db.get(KnowledgePage, hres["pages"][0]["id"])
            assert hp.format == "html" and hp.current_published_version_id
            version = store.get_version(db, owner, hp.id, hp.current_published_version_id)
            assert version.bundle_id == hdata["bundle_id"]
            assert version.status == VersionStatus.PUBLISHED.value
    finally:
        _cleanup(owner)


def test_import_zip_bundle_and_path_traversal_rejected(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-import2"
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            payload = _zip(
                {
                    "site/index.html": b"<h1>\xe4\xb8\x93\xe9\xa2\x98\xe9\xa6\x96\xe9\xa1\xb5</h1><p>\xe5\x86\x85\xe5\xae\xb9</p><script src='assets/app.js'></script>",
                    "site/assets/app.js": b"console.log(1)",
                    "site/detail.html": b"<h1>\xe8\xaf\xa6\xe6\x83\x85</h1><p>\xe8\xaf\xa6\xe7\xbb\x86\xe5\x86\x85\xe5\xae\xb9</p>",
                    "site/style.css": b"body{color:#000}",
                }
            )
            batch = import_service.parse_import(db, owner, filename="topic.zip", data=payload)
            data = import_service.serialize_import(batch)
            assert data["kind"] == "html_bundle"
            assert data["detected_pages"] == 2
            root = [c for c in data["candidates"] if c["is_root"]][0]
            assert root["html_entry_path"] == "site/index.html"
            assert all(c["bundle_id"] == data["bundle_id"] for c in data["candidates"])

            result = import_service.commit_import(
                db, owner, batch.id, new_collection_title="数学专题"
            )
            assert len(result["pages"]) == 2
            assert result["pages"][0]["collections"][0]["title"] == "数学专题"
            assert all(page["status"] == "published" for page in result["pages"])
            assert all(item["published"] for item in result["import"]["created_pages"])

            bad = _zip({"../evil.html": b"<h1>bad</h1>"})
            try:
                import_service.parse_import(db, owner, filename="bad.zip", data=bad)
                raise AssertionError("路径穿越应被拒绝")
            except KnowledgeError:
                pass
    finally:
        _cleanup(owner)
