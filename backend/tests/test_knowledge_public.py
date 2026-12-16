"""公共知识页发布：管理员快照、只读隔离与防混入测试。"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import jwt
from fastapi.testclient import TestClient
from sqlalchemy import delete, select

from app.config import settings
from app.db import SessionLocal
from app.main import app
from app.models import (
    Chunk,
    ConversationKnowledgeRef,
    Document,
    DocumentJob,
    KnowledgeCategory,
    KnowledgeCollectionPage,
    KnowledgePage,
    KnowledgePageSource,
    KnowledgePageTag,
    KnowledgePageVersion,
    KnowledgeTag,
    User,
)
from app.services.documents.knowledge_access import PUBLIC_OWNER_KEY
from app.services.knowledge import chat_refs
from app.services.knowledge import publication
from app.services.knowledge import publish as publish_service
from app.services.knowledge import search as search_service
from app.services.knowledge import store
from app.services.knowledge.errors import KnowledgeConflict, KnowledgeError, KnowledgeNotFound
from app.rag.indexer import index_document
from tests.test_knowledge_base import _cleanup


def _fake_embed(monkeypatch):
    monkeypatch.setattr(
        "app.services.knowledge.rag_sync.embed_texts",
        lambda texts: [[0.01] * settings.embed_dim for _ in texts],
    )
    def fail_embed(_texts):
        raise RuntimeError("embedding offline")

    monkeypatch.setattr("app.rag.retrieve.embed_texts", fail_embed)
    monkeypatch.setattr(settings, "rerank_enabled", False)


def _cleanup_public(source_page_ids: list[str]) -> None:
    if not source_page_ids:
        return
    with SessionLocal() as db:
        public_pages = db.execute(
            select(KnowledgePage).where(
                KnowledgePage.owner_key == PUBLIC_OWNER_KEY,
                KnowledgePage.source_page_id.in_(source_page_ids),
            )
        ).scalars().all()
        public_ids = [page.id for page in public_pages]
        if public_ids:
            doc_ids = db.execute(
                select(Document.id).where(Document.source_page_id.in_(public_ids))
            ).scalars().all()
            if doc_ids:
                db.execute(delete(Chunk).where(Chunk.document_id.in_(doc_ids)))
                db.execute(delete(DocumentJob).where(DocumentJob.document_id.in_(doc_ids)))
                db.execute(delete(Document).where(Document.id.in_(doc_ids)))
            db.execute(delete(KnowledgePageTag).where(KnowledgePageTag.page_id.in_(public_ids)))
            db.execute(delete(KnowledgeCollectionPage).where(KnowledgeCollectionPage.page_id.in_(public_ids)))
            db.execute(delete(KnowledgePageSource).where(KnowledgePageSource.page_id.in_(public_ids)))
            db.execute(delete(ConversationKnowledgeRef).where(ConversationKnowledgeRef.page_id.in_(public_ids)))
            db.execute(delete(KnowledgePageVersion).where(KnowledgePageVersion.page_id.in_(public_ids)))
            db.execute(delete(KnowledgePage).where(KnowledgePage.id.in_(public_ids)))
        db.execute(delete(KnowledgeTag).where(KnowledgeTag.owner_key == PUBLIC_OWNER_KEY))
        db.execute(delete(KnowledgeCategory).where(KnowledgeCategory.owner_key == PUBLIC_OWNER_KEY))
        db.commit()


def _user(role: str = "member"):
    uid = str(uuid4())
    with SessionLocal() as db:
        db.add(
            User(
                id=uid,
                username=f"u{uuid4().hex[:12]}",
                email=f"{uuid4().hex[:12]}@example.com",
                password_hash="x",
                role=role,
                status="active",
            )
        )
        db.commit()
    issued = datetime.now(timezone.utc)
    token = jwt.encode(
        {"sub": uid, "iat": issued, "exp": issued + timedelta(hours=1)},
        settings.jwt_secret,
        algorithm="HS256",
    )
    return uid, token


def _client(uid: str, token: str) -> TestClient:
    client = TestClient(app)
    client.cookies.set("access_token", token)
    return client


def test_public_page_snapshot_isolation_and_guardrails(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-public-src"
    other = "user:kb-public-other"
    source_ids: list[str] = []
    _cleanup(owner)
    _cleanup(other)
    try:
        with SessionLocal() as db:
            page, v1 = store.create_page(
                db,
                owner,
                title="量子笔记",
                markdown_content="# 量子笔记\n\n量子纠缠用于公共知识库测试。",
                tags=["物理"],
            )
            source_ids.append(page.id)
            publish_service.publish_version(db, owner, page.id, v1.id)

            # 个人页不能自行公开，公共页也不能走普通个人接口
            try:
                store.update_page_meta(db, owner, page.id, visibility="public")
                raise AssertionError("个人页不应允许直接公开")
            except KnowledgeError:
                pass
            try:
                store.create_page(db, PUBLIC_OWNER_KEY, title="伪造公共页", markdown_content="坏内容")
                raise AssertionError("普通入口不应创建公共页")
            except KnowledgeError:
                pass

            published = publication.publish_public_page(db, "admin-test", page.id)
            public_page = published["page"]
            public_id = public_page["id"]
            assert public_page["owner_key"] if "owner_key" in public_page else True
            assert public_page["scope"] == "public" and public_page["readonly"] is True
            assert public_page["source_page_id"] == page.id
            assert public_page["source_version_id"] == v1.id
            assert published["sync_status"] == "pending"

            # 索引 worker 构建公共影子 chunk
            with SessionLocal() as worker_db:
                doc = worker_db.execute(
                    select(Document).where(
                        Document.source_page_id == public_id,
                        Document.status != "archived",
                    )
                ).scalars().first()
                assert doc is not None and doc.owner_key == PUBLIC_OWNER_KEY
                index_document(doc.id, doc.owner_key)

            # 其他用户的个人搜索绝不能混入公共内容；公共范围只能拿到公共副本
            personal_result = search_service.search_knowledge(
                db, other, "量子纠缠", scope="personal", limit=5
            )
            assert personal_result["items"] == []
            public_result = search_service.search_knowledge(
                db, other, "量子纠缠", scope="public", limit=5
            )
            public_chunks = [item for item in public_result["items"] if item["kind"] == "chunk"]
            assert public_chunks
            assert public_chunks[0]["page_id"] == public_id
            assert public_chunks[0]["scope"] == "public" and public_chunks[0]["readonly"] is True

            # 个人页更新不影响已发布公共副本
            v2 = store.create_pending_version(
                db, owner, page.id, markdown_content="# 量子笔记\n\n第二版新增内容：钻石结构。"
            )
            publish_service.publish_version(db, owner, page.id, v2.id)
            old_public_search = search_service.search_knowledge(
                db, other, "钻石结构", scope="public", limit=5
            )
            assert all(item["page_id"] != public_id for item in old_public_search["items"])
            owner_detail = store.get_page_detail(db, owner, page.id)
            assert owner_detail["publication"]["outdated"] is True

            # 管理员更新公共副本到新版本
            updated = publication.publish_public_page(db, "admin-test", page.id)
            assert updated["updated"] is True
            assert updated["version"]["version_no"] == 2
            assert updated["page"]["source_version_id"] == v2.id
            worker_db = SessionLocal()
            try:
                doc = worker_db.execute(
                    select(Document).where(
                        Document.source_page_id == public_id,
                        Document.status != "archived",
                    )
                ).scalars().first()
                index_document(doc.id, doc.owner_key)
            finally:
                worker_db.close()
            db.expire_all()
            new_public_search = search_service.search_knowledge(
                db, other, "钻石结构", scope="public", limit=5
            )
            assert any(item["page_id"] == public_id for item in new_public_search["items"])
            owner_detail = store.get_page_detail(db, owner, page.id)
            assert owner_detail["publication"]["outdated"] is False

            # 公共页只读：普通/个人接口修改、删除、发布都应被拒绝
            try:
                store.update_page_meta(db, PUBLIC_OWNER_KEY, public_id, title="篡改")
                raise AssertionError("公共页不应可修改")
            except KnowledgeConflict:
                pass
            try:
                store.delete_page(db, PUBLIC_OWNER_KEY, public_id)
                raise AssertionError("公共页不应可删除")
            except KnowledgeConflict:
                pass

            # 会话引用：他人可只读引用公共页，但不能以编辑模式引用
            refs, text = chat_refs.bind_knowledge_refs(other, "conv-pub", "run-pub", [public_id])
            assert refs[0]["scope"] == "public" and refs[0]["readonly"] is True
            assert "只读" in text
            try:
                chat_refs.bind_knowledge_refs(
                    other, "conv-pub", "run-pub-edit", [{"page_id": public_id, "mode": "edit"}]
                )
                raise AssertionError("公共页不应允许编辑引用")
            except chat_refs.KnowledgeRefError:
                pass

            # 下架后公共只读与搜索不再可见，个人页保留
            publication.unpublish_public_page(db, "admin-test", public_id)
            archived_search = search_service.search_knowledge(
                db, other, "钻石结构", scope="public", limit=5
            )
            assert archived_search["items"] == []
            try:
                store.get_page_detail(db, PUBLIC_OWNER_KEY, public_id)
                # 归档公共页不能通过公共读取接口访问（见 API 校验）；服务层查详情允许，但状态必须归档
                archived_page = db.get(KnowledgePage, public_id)
                assert archived_page.status == "archived"
            except KnowledgeNotFound:
                pass
            assert db.get(KnowledgePage, page.id).status == "published"

            # 来源个人页删除后，公共快照仍独立存在
            publication.publish_public_page(db, "admin-test", page.id)
            db.expire_all()
            # 重新发布后 source 页存在；删除个人页不影响公共副本
            store.delete_page(db, owner, page.id)
            db.expire_all()
            kept = db.get(KnowledgePage, public_id)
            assert kept is not None and kept.owner_key == PUBLIC_OWNER_KEY
            assert kept.status == "published"
    finally:
        _cleanup_public(source_ids)
        _cleanup(owner)
        _cleanup(other)


def test_legacy_public_visibility_on_personal_page_cannot_leak(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-public-legacy"
    other = "user:kb-public-legacy-other"
    _cleanup(owner)
    _cleanup(other)
    try:
        with SessionLocal() as db:
            page, version = store.create_page(
                db,
                owner,
                title="遗留可见性页面",
                markdown_content="# 遗留页面\n\n机密内容不应进入公共知识库。",
            )
            # 模拟历史脏数据：个人页残留 visibility=public
            page.visibility = "public"
            db.commit()
            publish_service.publish_version(db, owner, page.id, version.id)
            db.expire_all()
            # 影子文档仍必须归个人知识库，公共搜索与聊天 RAG 均不可见
            doc = db.execute(
                select(Document).where(Document.source_page_id == page.id)
            ).scalars().first()
            assert doc is not None and doc.owner_key == owner and doc.kb_id != PUBLIC_OWNER_KEY
            assert search_service.search_knowledge(
                db, other, "机密内容", scope="public", limit=5
            )["items"] == []
            assert search_service.search_knowledge(
                db, other, "机密内容", scope="personal", limit=5
            )["items"] == []
            # 只有本人个人范围可检索
            own = search_service.search_knowledge(db, owner, "机密内容", scope="personal", limit=5)
            assert any(item["page_id"] == page.id for item in own["items"])
    finally:
        _cleanup(owner)
        _cleanup(other)


def test_public_page_api_permissions_and_read(monkeypatch):
    _fake_embed(monkeypatch)
    member_id, member_token = _user("member")
    admin_id, admin_token = _user("admin")
    other_id, other_token = _user("member")
    member_owner = f"user:{member_id}"
    member = _client(member_id, member_token)
    admin = _client(admin_id, admin_token)
    other = _client(other_id, other_token)
    source_ids: list[str] = []
    try:
        created = member.post(
            "/api/knowledge/pages",
            json={
                "title": "公共 API 测试页",
                "markdown_content": "# 公共 API\n\n公共知识页接口验证内容。",
            },
        )
        assert created.status_code == 200, created.text
        page_id = created.json()["page"]["id"]
        version_id = created.json()["version"]["id"]
        source_ids.append(page_id)
        published = member.post(f"/api/knowledge/pages/{page_id}/versions/{version_id}/publish")
        assert published.status_code == 200, published.text

        # 普通用户不能发布公共页
        denied = member.post(
            "/api/knowledge/admin/public-pages/publish",
            json={"source_page_id": page_id},
        )
        assert denied.status_code == 403
        # 个人页通过普通接口公开被拒绝
        self_public = member.patch(f"/api/knowledge/pages/{page_id}", json={"visibility": "public"})
        assert self_public.status_code in (400, 422)

        ok = admin.post(
            "/api/knowledge/admin/public-pages/publish",
            json={"source_page_id": page_id},
        )
        assert ok.status_code == 200, ok.text
        public_page = ok.json()["page"]
        public_id = public_page["id"]
        assert public_page["scope"] == "public"

        # 其他普通用户只读访问公共列表与详情，个人列表不包含公共页
        listed = other.get("/api/knowledge/public/pages")
        assert listed.status_code == 200, listed.text
        assert any(item["id"] == public_id for item in listed.json()["items"])
        personal_list = other.get("/api/knowledge/pages")
        assert all(item["id"] != public_id for item in personal_list.json()["items"])
        detail = other.get(f"/api/knowledge/public/pages/{public_id}")
        assert detail.status_code == 200, detail.text
        assert detail.json()["scope"] == "public"
        # 公共页不能从个人接口读取/修改
        assert other.get(f"/api/knowledge/pages/{public_id}").status_code == 404
        assert other.patch(
            f"/api/knowledge/admin/public-pages/{public_id}", json={"title": "x"}
        ).status_code == 403

        # 管理员可下架，下架后公共详情不可读
        unpublish = admin.post(f"/api/knowledge/admin/public-pages/{public_id}/unpublish")
        assert unpublish.status_code == 200, unpublish.text
        assert other.get(f"/api/knowledge/public/pages/{public_id}").status_code == 404
    finally:
        _cleanup_public(source_ids)
        for owner in (member_owner, f"user:{admin_id}", f"user:{other_id}"):
            with SessionLocal() as db:
                db.execute(delete(User).where(User.id == owner.removeprefix("user:")))
                db.commit()
            _cleanup(owner)
