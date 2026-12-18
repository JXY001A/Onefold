"""知识页批量修改：按 run 聚合、批量发布部分成功、警告确认、放弃与归属隔离。"""

from __future__ import annotations

from sqlalchemy import delete, select

from app.db import SessionLocal
from app.knowledge_status import VersionStatus
from app.models import (
    Chunk,
    ConversationKnowledgeRef,
    Document,
    DocumentJob,
    KnowledgePage,
    KnowledgePageTag,
    KnowledgePageVersion,
    KnowledgeCollectionPage,
)
from app.config import settings
from app.services.knowledge import edit_batches as batch_service
from app.services.knowledge import publish as publish_service
from app.services.knowledge import store
from app.services.knowledge.errors import KnowledgeNotFound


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
        db.execute(delete(ConversationKnowledgeRef).where(ConversationKnowledgeRef.page_id.in_(page_ids)))
        db.execute(delete(KnowledgePage).where(KnowledgePage.owner_key == owner_key))
        db.commit()


def _fake_embed(monkeypatch):
    monkeypatch.setattr(
        "app.services.knowledge.rag_sync.embed_texts",
        lambda texts: [[0.01] * settings.embed_dim for _ in texts],
    )
    monkeypatch.setattr(
        "app.rag.embed.embed_texts",
        lambda texts: [[0.01] * settings.embed_dim for _ in texts],
    )


def _pending_page(db, owner: str, title: str, content: str, *, run_id: str, conversation_id: str = "conv-batch"):
    page, initial = store.create_page(db, owner, title=title, markdown_content=f"# {title}\n\n初始内容")
    publish_service.publish_version(db, owner, page.id, initial.id)
    return store.create_pending_version(
        db,
        owner,
        page.id,
        markdown_content=content,
        change_summary=f"修改 {title}",
        source_conversation_id=conversation_id,
        source_run_id=run_id,
    )


def test_batch_aggregate_publish_partial_and_warnings(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-batch"
    other = "user:kb-batch-other"
    _cleanup(owner)
    _cleanup(other)
    try:
        with SessionLocal() as db:
            p_ok = _pending_page(db, owner, "正常页", "# 正常页\n\n可发布内容", run_id="run-1")
            p_conflict = _pending_page(db, owner, "冲突页", "# 冲突页\n\n基线过期", run_id="run-1")
            p_conflict.base_version_id = "stale-base"
            db.commit()
            p_bad = _pending_page(db, owner, "空页", "   ", run_id="run-1")

            # 批次查询只返回当前 owner 的版本，且包含预检与状态计数
            batch = batch_service.get_edit_batch(db, owner, "run-1")
            assert batch["counts"]["total"] == 3
            assert batch["counts"]["pending"] == 3
            assert {item["page_id"] for item in batch["items"]} == {
                p_ok.page_id,
                p_conflict.page_id,
                p_bad.page_id,
            }
            listed = batch_service.list_edit_batches(db, owner, "conv-batch")
            assert [b["batch_id"] for b in listed["batches"]] == ["run-1"]
            try:
                batch_service.get_edit_batch(db, other, "run-1")
                raise AssertionError("其他用户不应读到该批次")
            except KnowledgeNotFound:
                pass

            # 未确认提醒项时不会发布，只返回 needs_confirmation
            items = [
                {"page_id": item["page_id"], "version_id": item["version_id"]}
                for item in batch["items"]
            ]
            gated = batch_service.publish_edit_batch(db, owner, "run-1", items, confirm_warnings=False)
            statuses = {r["page_id"]: r["status"] for r in gated["results"]}
            assert statuses[p_ok.page_id] == "needs_confirmation"
            assert statuses[p_conflict.page_id] == "failed"
            assert statuses[p_bad.page_id] == "failed"
            assert gated["counts"]["needs_confirmation"] == 1

            # 确认提醒后：正常页成功，冲突页与空页单独失败，不影响其他页面
            result = batch_service.publish_edit_batch(db, owner, "run-1", items, confirm_warnings=True)
            by_page = {r["page_id"]: r for r in result["results"]}
            assert by_page[p_ok.page_id]["status"] == "published"
            assert by_page[p_conflict.page_id]["status"] == "failed"
            assert "页面已更新" in by_page[p_conflict.page_id]["error"]
            assert by_page[p_bad.page_id]["status"] == "failed"
            assert result["counts"] == {"published": 1, "failed": 2}

            db.refresh(p_ok)
            assert p_ok.status == VersionStatus.PUBLISHED.value
            db.refresh(p_conflict)
            assert p_conflict.status == VersionStatus.PENDING.value

            # 重复提交已发布版本幂等返回 already_processed
            retry = batch_service.publish_edit_batch(
                db,
                owner,
                "run-1",
                [{"page_id": p_ok.page_id, "version_id": p_ok.id}],
                confirm_warnings=True,
            )
            assert retry["results"][0]["status"] == "already_processed"

            # 跨用户提交按项失败，不泄露也不改动
            foreign = batch_service.publish_edit_batch(
                db,
                other,
                "run-1",
                [{"page_id": p_ok.page_id, "version_id": p_ok.id}],
                confirm_warnings=True,
            )
            assert foreign["results"][0]["status"] == "failed"
            assert "不存在" in foreign["results"][0]["error"]

            # 批次状态以后端为准：已发布 1、待确认 2
            after = batch_service.get_edit_batch(db, owner, "run-1")
            assert after["counts"]["published"] == 1
            assert after["counts"]["pending"] == 2
    finally:
        _cleanup(owner)
        _cleanup(other)


def test_batch_discard_and_reused_pending_moves_to_latest_run(monkeypatch):
    _fake_embed(monkeypatch)
    owner = "user:kb-batch-discard"
    _cleanup(owner)
    try:
        with SessionLocal() as db:
            first = _pending_page(db, owner, "放弃页", "# 放弃页\n\n草稿", run_id="run-a")
            keep = _pending_page(db, owner, "保留页", "# 保留页\n\n草稿", run_id="run-a")
            reused = _pending_page(db, owner, "复用页", "# 复用页\n\n第一版", run_id="run-a")

            # 同页再次修改：复用 pending 版本并归属最新 run
            newer = store.create_pending_version(
                db,
                owner,
                reused.page_id,
                markdown_content="# 复用页\n\n第二版",
                change_summary="第二次修改",
                source_conversation_id="conv-batch",
                source_run_id="run-b",
            )
            assert newer.id == reused.id
            assert newer.source_run_id == "run-b"

            old_batch = batch_service.get_edit_batch(db, owner, "run-a")
            assert {item["page_id"] for item in old_batch["items"]} == {first.page_id, keep.page_id}
            stale = batch_service.publish_edit_batch(
                db,
                owner,
                "run-a",
                [{"page_id": reused.page_id, "version_id": reused.id}],
                confirm_warnings=True,
            )
            assert stale["results"][0]["status"] == "failed"
            assert "新的修改批次" in stale["results"][0]["error"]

            # 新批次能查到这个待确认版本
            new_batch = batch_service.get_edit_batch(db, owner, "run-b")
            assert [item["version_id"] for item in new_batch["items"]] == [newer.id]

            # 批量放弃只影响传入项，其他页面不受影响
            discarded = batch_service.discard_edit_batch(
                db,
                owner,
                "run-a",
                [{"page_id": first.page_id, "version_id": first.id}],
            )
            assert discarded["results"][0]["status"] == "discarded"
            db.refresh(first)
            assert first.status == VersionStatus.DISCARDED.value
            db.refresh(keep)
            assert keep.status == VersionStatus.PENDING.value

            page = db.get(KnowledgePage, first.page_id)
            db.refresh(page)
            assert page.pending_version_id is None
            # 放弃草稿不影响线上已发布版本
            assert page.current_published_version_id is not None
            published = db.get(KnowledgePageVersion, page.current_published_version_id)
            assert published is not None and published.status == VersionStatus.PUBLISHED.value

            again = batch_service.discard_edit_batch(
                db,
                owner,
                "run-a",
                [{"page_id": first.page_id, "version_id": first.id}],
            )
            assert again["results"][0]["status"] == "already_processed"
    finally:
        _cleanup(owner)
