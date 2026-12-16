"""知识页已发布版本的 RAG 影子索引。

只有 published 的 current_published_version 会生成状态为 ready 的影子文档；
草稿、待确认、已废弃版本与归档页面的影子文档会被移出检索。
"""

from __future__ import annotations

from hashlib import sha256
from uuid import uuid4

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ...config import settings
from ...db import SessionLocal
from ...job_status import DocumentJobStage, DocumentJobStatus
from ...knowledge_status import KnowledgeSyncStatus, PageStatus
from ...models import (
    Chunk,
    Document,
    DocumentJob,
    KnowledgePage,
    KnowledgePageVersion,
    now,
)
from ...rag.chunk import chunk_blocks
from ...rag.embed import embed_texts
from ..documents.knowledge_access import (
    PUBLIC_OWNER_KEY,
    ensure_public_kb,
    get_or_create_personal_kb,
)
from . import extract
from .bundles import bundle_text


def _blocks_for(db: Session, version: KnowledgePageVersion):
    if version.content_type == "html":
        if not version.bundle_id or not version.html_entry_path:
            return []
        html = bundle_text(db, version.bundle_id, version.html_entry_path)
        return extract.html_blocks(html)
    return extract.markdown_blocks(version.markdown_content or "")


def _set_doc_archived(db: Session, doc: Document) -> None:
    db.execute(delete(Chunk).where(Chunk.document_id == doc.id))
    doc.status = "archived"
    doc.chunk_count = 0
    doc.index_status = KnowledgeSyncStatus.SKIPPED.value
    doc.expires_at = None


def remove_page_shadows(db: Session, page: KnowledgePage, *, keep_document_id: str | None = None) -> None:
    docs = db.execute(
        select(Document).where(Document.source_kind == "knowledge_page", Document.source_page_id == page.id)
    ).scalars().all()
    for doc in docs:
        if doc.id == keep_document_id:
            continue
        _set_doc_archived(db, doc)


def _build_chunk_rows(doc: Document, version: KnowledgePageVersion, specs, vectors) -> list[Chunk]:
    rows: list[Chunk] = []
    seen: set[tuple[str, str]] = set()
    parent_ids: dict[int, str] = {}
    child_vectors = iter(vectors)
    for spec in specs:
        key = (spec.kind, spec.content_hash)
        if key in seen:
            if spec.kind == "parent":
                parent_ids[spec.index] = next(
                    row.id for row in rows if row.kind == "parent" and row.content_hash == spec.content_hash
                )
            continue
        seen.add(key)
        chunk_id = str(uuid4())
        if spec.kind == "parent":
            parent_ids[spec.index] = chunk_id
        is_child = spec.kind == "child"
        rows.append(
            Chunk(
                id=chunk_id,
                document_id=doc.id,
                owner_key=doc.owner_key,
                user_id=None,
                parent_id=parent_ids.get(spec.parent_index) if is_child else None,
                kind=spec.kind,
                chunk_index=spec.index,
                heading_path=spec.heading_path,
                text=spec.text,
                search_text=spec.search_text or None,
                page=spec.page,
                token_count=spec.token_count,
                content_hash=spec.content_hash,
                embedding=next(child_vectors) if is_child else None,
                embed_model=settings.embed_model if is_child else None,
                embed_status="ready" if is_child else "skipped",
                page_id=version.page_id,
                version_id=version.id,
                section_anchor=(spec.heading_path or "")[:128] or None,
            )
        )
    return rows


def _shadow_doc(db: Session, page: KnowledgePage, version: KnowledgePageVersion) -> Document:
    # 公共归属只认 owner_key=public 的副本，杜绝个人页误写入公共知识库作用域
    is_public = page.owner_key == PUBLIC_OWNER_KEY
    if is_public:
        kb = ensure_public_kb(db)
        owner_key = PUBLIC_OWNER_KEY
        kind = "public"
    else:
        kb = get_or_create_personal_kb(db, page.owner_key)
        owner_key = page.owner_key
        kind = "personal"
    existing = db.execute(
        select(Document).where(
            Document.source_kind == "knowledge_page",
            Document.source_page_id == page.id,
            Document.source_version_id == version.id,
            Document.status != "archived",
        )
    ).scalars().all()
    for row in existing:
        if row.kb_id == kb.id and row.owner_key == owner_key and row.kind == kind:
            return row
        # 可见范围变化后影子文档需要迁移到对应的知识库作用域
        _set_doc_archived(db, row)
    suffix = ".html" if version.content_type == "html" else ".md"
    timestamp = now()
    doc = Document(
        id=str(uuid4()),
        user_id=None,
        kb_id=kb.id,
        owner_key=owner_key,
        conversation_id=None,
        filename=f"{(page.title or '知识页')[:200]}{suffix}",
        path=f"knowledge://{page.id}/{version.id}",
        size=0,
        mime="text/html" if version.content_type == "html" else "text/markdown",
        kind=kind,
        status="processing",
        page_count=None,
        chunk_count=0,
        source_kind="knowledge_page",
        source_page_id=page.id,
        source_version_id=version.id,
        index_status=KnowledgeSyncStatus.PENDING.value,
        created_at=timestamp,
    )
    db.add(doc)
    db.flush()
    return doc


def update_shadow_metadata(db: Session, page: KnowledgePage) -> None:
    """仅更新影子文档展示名，不重新 embedding；用于标题改名等轻量元信息变更。"""
    docs = db.execute(
        select(Document).where(
            Document.source_kind == "knowledge_page",
            Document.source_page_id == page.id,
            Document.status != "archived",
        )
    ).scalars().all()
    for doc in docs:
        suffix = ".html" if doc.filename and doc.filename.endswith(".html") else ".md"
        doc.filename = f"{(page.title or '知识页')[:200]}{suffix}"
    db.commit()


def _ensure_index_job(db: Session, doc: Document) -> None:
    """为影子文档准备后台索引任务；已有排队或执行中的任务时不重复创建。"""
    existing = db.execute(
        select(DocumentJob)
        .where(
            DocumentJob.document_id == doc.id,
            DocumentJob.status.in_(
                [DocumentJobStatus.PENDING.value, DocumentJobStatus.RUNNING.value]
            ),
        )
        .order_by(DocumentJob.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()
    if existing is not None:
        if existing.status == DocumentJobStatus.PENDING.value:
            existing.run_after = now()
            existing.last_error = None
        return
    db.add(
        DocumentJob(
            id=str(uuid4()),
            document_id=doc.id,
            owner_key=doc.owner_key or "",
            status=DocumentJobStatus.PENDING.value,
            stage=DocumentJobStage.KNOWLEDGE.value,
            run_after=now(),
            created_at=now(),
        )
    )


def defer_published_page_sync(db: Session, page: KnowledgePage) -> str:
    """仅创建待索引影子文档与队列任务，不在请求线程里等待远程 embedding。"""
    if page.status != PageStatus.PUBLISHED.value or not page.current_published_version_id:
        remove_page_shadows(db, page)
        db.commit()
        return KnowledgeSyncStatus.SKIPPED.value
    version = db.get(KnowledgePageVersion, page.current_published_version_id)
    if version is None:
        remove_page_shadows(db, page)
        db.commit()
        return KnowledgeSyncStatus.SKIPPED.value
    doc = _shadow_doc(db, page, version)
    doc.status = "processing"
    doc.error = None
    doc.index_status = KnowledgeSyncStatus.PENDING.value
    doc.filename = (
        f"{(page.title or '知识页')[:200]}"
        f"{'.html' if version.content_type == 'html' else '.md'}"
    )
    # 旧版本的影子文档立即退出检索，新版本在后台索引完成前保持 processing
    remove_page_shadows(db, page, keep_document_id=doc.id)
    _ensure_index_job(db, doc)
    db.commit()
    return KnowledgeSyncStatus.PENDING.value


def _archive_stale_shadow(db: Session, doc: Document) -> None:
    db.execute(delete(Chunk).where(Chunk.document_id == doc.id))
    doc.status = "archived"
    doc.chunk_count = 0
    doc.index_status = KnowledgeSyncStatus.SKIPPED.value
    doc.error = None
    db.commit()


def _index_shadow_document(
    db: Session, doc: Document, page: KnowledgePage, version: KnowledgePageVersion
) -> int:
    blocks = _blocks_for(db, version)
    specs = chunk_blocks(blocks)
    children = [spec.text for spec in specs if spec.kind == "child"]
    if not children:
        raise ValueError("已发布版本没有可索引文本")
    vectors = embed_texts(children)
    rows = _build_chunk_rows(doc, version, specs, vectors)
    db.execute(delete(Chunk).where(Chunk.document_id == doc.id))
    db.add_all(rows)
    doc.chunk_count = len(rows)
    doc.page_count = max((block.page or 0 for block in blocks), default=0) or None
    doc.status = "ready"
    doc.error = None
    doc.index_status = KnowledgeSyncStatus.READY.value
    doc.filename = (
        f"{(page.title or '知识页')[:200]}"
        f"{'.html' if version.content_type == 'html' else '.md'}"
    )
    remove_page_shadows(db, page, keep_document_id=doc.id)
    db.commit()
    return len(rows)


def index_shadow_document(document_id: str, owner_key: str) -> int:
    """index-worker 入口：为知识页影子文档构建 chunks 与向量。"""
    db = SessionLocal()
    try:
        doc = db.get(Document, document_id)
        if doc is None or doc.owner_key != owner_key or doc.source_kind != "knowledge_page":
            raise ValueError("知识页影子文档不存在或归属不匹配")
        if doc.status == "archived":
            return 0
        page = db.get(KnowledgePage, doc.source_page_id) if doc.source_page_id else None
        version = db.get(KnowledgePageVersion, doc.source_version_id) if doc.source_version_id else None
        if (
            page is None
            or version is None
            or page.owner_key != owner_key
            or page.status != PageStatus.PUBLISHED.value
            or page.current_published_version_id != version.id
        ):
            _archive_stale_shadow(db, doc)
            return 0
        doc.status = "processing"
        doc.error = None
        doc.index_status = KnowledgeSyncStatus.PENDING.value
        db.commit()
        return _index_shadow_document(db, doc, page, version)
    except Exception as exc:
        db.rollback()
        with SessionLocal() as failed:
            doc = failed.get(Document, document_id)
            if doc is not None and doc.status != "archived":
                doc.status = "failed"
                doc.index_status = KnowledgeSyncStatus.FAILED.value
                doc.error = f"{type(exc).__name__}: {str(exc)[:300]}"
                failed.commit()
        raise
    finally:
        db.close()


def sync_published_page(db: Session, page: KnowledgePage) -> str:
    """把页面当前已发布版本同步到 RAG；返回 ready / failed / skipped。"""
    if page.status != PageStatus.PUBLISHED.value or not page.current_published_version_id:
        remove_page_shadows(db, page)
        db.commit()
        return KnowledgeSyncStatus.SKIPPED.value
    version = db.get(KnowledgePageVersion, page.current_published_version_id)
    if version is None:
        remove_page_shadows(db, page)
        db.commit()
        return KnowledgeSyncStatus.SKIPPED.value
    doc = _shadow_doc(db, page, version)
    try:
        blocks = _blocks_for(db, version)
        specs = chunk_blocks(blocks)
        children = [spec.text for spec in specs if spec.kind == "child"]
        if not children:
            raise ValueError("已发布版本没有可索引文本")
        vectors = embed_texts(children)
        rows = _build_chunk_rows(doc, version, specs, vectors)
        # 先准备好新切片和向量，再替换旧数据，避免失败时丢失旧索引
        db.execute(delete(Chunk).where(Chunk.document_id == doc.id))
        db.add_all(rows)
        doc.chunk_count = len(rows)
        doc.page_count = max((block.page or 0 for block in blocks), default=0) or None
        doc.status = "ready"
        doc.error = None
        doc.index_status = KnowledgeSyncStatus.READY.value
        doc.filename = f"{(page.title or '知识页')[:200]}{'.html' if version.content_type == 'html' else '.md'}"
        remove_page_shadows(db, page, keep_document_id=doc.id)
        db.commit()
        return KnowledgeSyncStatus.READY.value
    except Exception as exc:
        db.rollback()
        # 失败也要确保旧版本不继续被检索
        page = db.get(KnowledgePage, page.id)
        version = db.get(KnowledgePageVersion, version.id)
        if page is not None and version is not None:
            doc = _shadow_doc(db, page, version)
            db.execute(delete(Chunk).where(Chunk.document_id == doc.id))
            doc.chunk_count = 0
            doc.status = "failed"
            doc.error = f"{type(exc).__name__}: {str(exc)[:300]}"
            doc.index_status = KnowledgeSyncStatus.FAILED.value
            remove_page_shadows(db, page, keep_document_id=doc.id)
            db.commit()
        return KnowledgeSyncStatus.FAILED.value
