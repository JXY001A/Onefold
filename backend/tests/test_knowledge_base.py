"""个人知识库核心：分类层级、版本状态机、发布与 RAG 同步。"""

from __future__ import annotations

from fastapi.testclient import TestClient
from sqlalchemy import delete, select

from app.config import settings
from app.db import SessionLocal
from app.knowledge_status import KnowledgeSyncStatus, PageStatus, VersionStatus
from app.main import app
from app.models import (
    Chunk,
    ConversationKnowledgeRef,
    Document,
    DocumentJob,
    KnowledgeAction,
    KnowledgeBundle,
    KnowledgeBundleFile,
    KnowledgeCategory,
    KnowledgeCollection,
    KnowledgeCollectionPage,
    KnowledgeImportBatch,
    KnowledgePage,
    KnowledgePageSource,
    KnowledgePageTag,
    KnowledgePageVersion,
    KnowledgeTag,
)
from app.rag.query import lexical_candidates
from app.services.knowledge import publish as publish_service
from app.services.knowledge import store, taxonomy
from app.services.knowledge.errors import KnowledgeConflict, KnowledgeError, KnowledgeNotFound


def _cleanup(owner_key: str) -> None:
    with SessionLocal() as db:
        page_ids = select(KnowledgePage.id).where(KnowledgePage.owner_key == owner_key)
        doc_ids = select(Document.id).where(Document.source_page_id.in_(page_ids))
        db.execute(delete(Chunk).where(Chunk.document_id.in_(doc_ids)))
        db.execute(delete(DocumentJob).where(DocumentJob.document_id.in_(doc_ids)))
        db.execute(delete(Document).where(Document.id.in_(doc_ids)))
        db.execute(delete(KnowledgePageVersion).where(KnowledgePageVersion.page_id.in_(page_ids)))
        db.execute(delete(KnowledgePageTag).where(KnowledgePageTag.page_id.in_(page_ids)))
        db.execute(delete(KnowledgeCollectionPage).where(KnowledgeCollectionPage.page_id.in_(page_ids)))
        db.execute(delete(KnowledgePageSource).where(KnowledgePageSource.page_id.in_(page_ids)))
        db.execute(delete(ConversationKnowledgeRef).where(ConversationKnowledgeRef.page_id.in_(page_ids)))
        db.execute(delete(KnowledgePage).where(KnowledgePage.owner_key == owner_key))
        db.execute(delete(KnowledgeAction).where(KnowledgeAction.owner_key == owner_key))
        db.execute(delete(KnowledgeCollection).where(KnowledgeCollection.owner_key == owner_key))
        db.execute(delete(KnowledgeTag).where(KnowledgeTag.owner_key == owner_key))
        db.execute(delete(KnowledgeCategory).where(KnowledgeCategory.owner_key == owner_key))
        db.execute(delete(KnowledgeImportBatch).where(KnowledgeImportBatch.owner_key == owner_key))
        db.execute(delete(KnowledgeBundleFile).where(KnowledgeBundleFile.bundle_id.in_(select(KnowledgeBundle.id).where(KnowledgeBundle.owner_key == owner_key))))
        db.execute(delete(KnowledgeBundle).where(KnowledgeBundle.owner_key == owner_key))
        db.commit()


def _fake_embed(monkeypatch):
    monkeypatch.setattr("app.services.knowledge.rag_sync.embed_texts", lambda texts: [[0.01] * settings.embed_dim for _ in texts])


def test_category_depth_and_merge():
    owner = "user:kb-cat"
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            root = taxonomy.create_category(db, owner, name="数学")
            child = taxonomy.create_category(db, owner, name="线性代数", parent_id=root.id)
            try:
                taxonomy.create_category(db, owner, name="矩阵", parent_id=child.id)
                raise AssertionError("超过两层应失败")
            except KnowledgeError:
                pass
            try:
                taxonomy.create_category(db, owner, name="数学")
                raise AssertionError("同级同名应失败")
            except KnowledgeConflict:
                pass
            page, _ = store.create_page(db, owner, title="矩阵分解", category_id=child.id, markdown_content="# 矩阵分解\n\n内容")
            other = taxonomy.create_category(db, owner, name="代数")
            moved = taxonomy.merge_category(db, owner, child.id, other.id)
            assert moved == 1
            db.refresh(page)
            assert page.category_id == other.id
            try:
                taxonomy.delete_category(db, owner, other.id)
                raise AssertionError("分类下仍有页面不应允许删除")
            except KnowledgeConflict:
                pass
    finally:
        _cleanup(owner)


def test_reorder_categories_only_changes_same_level_order():
    owner = "user:kb-cat-order"
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            first = taxonomy.create_category(db, owner, name="数学")
            second = taxonomy.create_category(db, owner, name="工程")
            third = taxonomy.create_category(db, owner, name="Agent")
            child = taxonomy.create_category(db, owner, name="线性代数", parent_id=first.id)
            taxonomy.reorder_categories(
                db,
                owner,
                parent_id=None,
                ordered_ids=[third.id, first.id, second.id],
            )
            roots = taxonomy.list_categories(db, owner)
            assert [item["id"] for item in roots] == [third.id, first.id, second.id]
            # 子分类独立排序，不受同级的父分类重排影响
            taxonomy.reorder_categories(
                db,
                owner,
                parent_id=first.id,
                ordered_ids=[child.id],
            )
            refreshed = taxonomy.list_categories(db, owner)
            parent = next(item for item in refreshed if item["id"] == first.id)
            assert [item["id"] for item in parent["children"]] == [child.id]
            try:
                taxonomy.reorder_categories(
                    db,
                    owner,
                    parent_id=None,
                    ordered_ids=["not-exist"],
                )
                raise AssertionError("不存在分类应失败")
            except KnowledgeNotFound:
                pass
    finally:
        _cleanup(owner)


def test_publish_state_machine_and_published_only_rag(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-flow"
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            page, v1 = store.create_page(
                db,
                owner,
                title="向量检索",
                markdown_content="# 向量检索\n\nOnefold 使用 pgvector 做向量检索。",
                change_summary="初稿",
            )
            assert page.status == PageStatus.INBOX.value
            assert v1.status == VersionStatus.PENDING.value
            # 待确认内容不进 RAG
            assert lexical_candidates(db, "pgvector 向量检索", owner, None, 10) == []

            result = publish_service.publish_version(db, owner, page.id, v1.id)
            assert result["sync_status"] == KnowledgeSyncStatus.READY.value
            assert result["page"]["status"] == PageStatus.PUBLISHED.value
            db.refresh(v1)
            assert v1.status == VersionStatus.PUBLISHED.value
            hits = lexical_candidates(db, "pgvector 向量检索", owner, None, 10)
            assert hits
            assert hits[0].page_id == page.id
            assert hits[0].version_id == v1.id
            chunk = db.get(Chunk, hits[0].id)
            assert chunk.page_id == page.id and chunk.version_id == v1.id

            # 新 pending 未发布时不替换线上索引
            v2 = store.create_pending_version(
                db, owner, page.id, markdown_content="# 向量检索\n\n草稿提到新词 foobar。", change_summary="修改"
            )
            assert v2.version_no == 2
            assert all(c.version_id == v1.id for c in lexical_candidates(db, "pgvector 向量检索", owner, None, 10))
            assert lexical_candidates(db, "foobar", owner, None, 10) == []

            published = publish_service.publish_version(db, owner, page.id, v2.id)
            assert published["page"]["version_no"] == 2
            db.refresh(v1)
            assert v1.status == VersionStatus.SUPERSEDED.value
            hits2 = lexical_candidates(db, "foobar", owner, None, 10)
            assert hits2 and hits2[0].version_id == v2.id
            old_docs = db.execute(select(Document).where(Document.source_version_id == v1.id)).scalars().all()
            assert old_docs and old_docs[0].status == "archived"
            assert db.execute(select(Chunk).where(Chunk.version_id == v1.id)).scalars().all() == []

            # 归档移出 RAG；恢复重新可检索
            publish_service.archive_page(db, owner, page.id)
            assert lexical_candidates(db, "foobar", owner, None, 10) == []
            publish_service.restore_page(db, owner, page.id)
            assert lexical_candidates(db, "foobar", owner, None, 10)

            # 回滚到 v1 进入待确认，确认后才生效
            pending = publish_service.rollback_page(db, owner, page.id, v1.id)
            assert pending.status == VersionStatus.PENDING.value
            assert pending.version_no == 3
            publish_service.publish_version(db, owner, page.id, pending.id)
            assert lexical_candidates(db, "pgvector 向量检索", owner, None, 10)
            assert lexical_candidates(db, "foobar", owner, None, 10) == []

            # 基于旧版本生成的 pending 发布时冲突
            stale = store.create_pending_version(db, owner, page.id, markdown_content="旧基线内容", base_version_id="stale")
            try:
                publish_service.publish_version(db, owner, page.id, stale.id)
                raise AssertionError("旧基线应返回冲突")
            except KnowledgeConflict:
                pass

            # 丢弃 pending 不影响线上
            publish_service.discard_pending(db, owner, page.id, stale.id)
            db.refresh(stale)
            assert stale.status == VersionStatus.DISCARDED.value
            assert lexical_candidates(db, "pgvector 向量检索", owner, None, 10)
    finally:
        _cleanup(owner)


def test_html_bundle_preview_and_owner_isolation(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-html"
    other = "user:kb-other"
    _cleanup(owner)
    _cleanup(other)
    try:
        with TestClient(app) as client:
            assert client.post("/api/auth/guest").status_code == 200
            guest_id = client.cookies["guest_id"]
            guest_owner = f"guest:{guest_id}"
            try:
                res = client.post(
                    "/api/knowledge/pages",
                    json={
                        "title": "HTML 页面",
                        "format": "html",
                        "html_content": "<h1>标题</h1><p>HTML 知识内容</p>",
                        "files": {"assets/app.js": "console.log(1)"},
                    },
                )
                assert res.status_code == 200, res.text
                data = res.json()
                page_id = data["page"]["id"]
                version_id = data["version"]["id"]
                preview = client.get(f"/api/knowledge/preview/{version_id}")
                assert preview.status_code == 200
                assert preview.json()["render"]["html_url"].endswith("/assets/index.html")
                assert client.get(f"/api/knowledge/preview/{version_id}/assets/index.html").status_code == 200
                assert client.get(f"/api/knowledge/preview/{version_id}/assets/assets/app.js").status_code == 200
                assert client.get(f"/api/knowledge/preview/{version_id}/assets/../secret").status_code in (404, 400)

                created = client.post(
                    "/api/knowledge/pages",
                    json={"title": "Markdown 页面", "markdown_content": "# 标题\n\n正文 pdfcontent"},
                )
                md_page, md_version = created.json()["page"], created.json()["version"]
                assert client.post(f"/api/knowledge/pages/{md_page['id']}/versions/{md_version['id']}/publish").status_code == 200
                listed = client.get("/api/knowledge/pages").json()
                assert listed["total"] >= 2
                assert client.patch(f"/api/knowledge/pages/{md_page['id']}", json={"tags": ["检索", "RAG"]}).json()["tags"] == ["RAG", "检索"]
            finally:
                _cleanup(guest_owner)

        with SessionLocal() as db:
            page, version = store.create_page(db, owner, title="隔离页面", markdown_content="秘密内容")
            try:
                store.get_page(db, other, page.id)
                raise AssertionError("跨用户读取应失败")
            except KnowledgeNotFound:
                pass
            try:
                store.get_version(db, other, page.id, version.id)
                raise AssertionError("跨用户读取版本应失败")
            except KnowledgeNotFound:
                pass
    finally:
        _cleanup(owner)
        _cleanup(other)


def test_delete_page_and_batch_delete(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-delete"
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            p1, v1 = store.create_page(db, owner, title="待删除一", markdown_content="# 一\n\n内容", tags=["测试"])
            p2, v2 = store.create_page(db, owner, title="待删除二", markdown_content="# 二\n\n内容")
            store.update_page_meta(db, owner, p1.id, category_id=None)
            taxonomy.add_page_to_collection(
                db, owner, taxonomy.create_collection(db, owner, title="专题").id, p1.id
            )
            publish_service.publish_version(db, owner, p1.id, v1.id)
            assert lexical_candidates(db, "内容", owner, None, 10)
            store.delete_page(db, owner, p1.id)
            assert db.get(KnowledgePage, p1.id) is None
            assert db.execute(select(Document).where(Document.source_page_id == p1.id)).scalars().all() == []
            deleted = store.delete_pages(db, owner, [p2.id, "not-exist"])
            assert deleted == [p2.id]
            assert db.get(KnowledgePage, p2.id) is None
            try:
                store.delete_page(db, owner, p1.id)
                raise AssertionError("已删除页面再次删除应 404")
            except KnowledgeNotFound:
                pass
    finally:
        _cleanup(owner)


def test_pending_version_preview_refreshes_and_disables_cache():
    """复用同一 pending 版本更新内容后，预览资源必须立即返回新内容且不缓存。"""
    from app.services.knowledge.bundles import bundle_text, save_bundle

    with TestClient(app) as client:
        assert client.post("/api/auth/guest").status_code == 200
        guest_id = client.cookies["guest_id"]
        owner = f"guest:{guest_id}"
        try:
            created = client.post(
                "/api/knowledge/pages",
                json={"title": "草稿刷新页", "format": "html", "html_content": "<h1>旧内容</h1>"},
            )
            assert created.status_code == 200, created.text
            page_id = created.json()["page"]["id"]
            version_id = created.json()["version"]["id"]
            asset_url = f"/api/knowledge/preview/{version_id}/assets/index.html"
            first = client.get(asset_url)
            assert first.status_code == 200
            assert "旧内容" in first.text
            assert "no-store" in first.headers.get("cache-control", "")

            # 同一页继续修改会复用 pending 版本；预览必须反映新 bundle 内容
            with SessionLocal() as db:
                bundle = save_bundle(
                    db,
                    owner,
                    {"index.html": "<h1>新内容</h1>".encode("utf-8")},
                    root_entry="index.html",
                )
                updated = store.create_pending_version(
                    db,
                    owner,
                    page_id,
                    content_type="html",
                    bundle_id=bundle.id,
                    html_entry_path="index.html",
                    change_summary="二次修改",
                )
                assert updated.id == version_id
                assert bundle_text(db, updated.bundle_id, "index.html") == "<h1>新内容</h1>"
            second = client.get(asset_url)
            assert second.status_code == 200
            assert "新内容" in second.text and "旧内容" not in second.text
            assert "no-store" in second.headers.get("cache-control", "")
        finally:
            _cleanup(owner)
