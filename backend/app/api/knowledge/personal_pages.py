"""个人知识库：知识页与版本 API。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.knowledge_status import CreatorType, PageFormat
from app.services.knowledge import publish as publish_service
from app.services.documents.knowledge_access import public_read_allowed
from app.services.knowledge import preview, search as search_service, store
from app.services.knowledge import share as share_service
from app.services.knowledge.bundles import bundle_text, find_bundle_file, render_html_with_inlined_assets, save_bundle
from app.services.knowledge.errors import KnowledgeError, KnowledgeNotFound
from app.services.knowledge.export import build_download_response
from ..core.deps import Principal, current_principal

router = APIRouter()

# 预览资源允许随 pending 草稿原地更新，禁止浏览器缓存旧 HTML/资源
_PREVIEW_NO_CACHE = {"Cache-Control": "no-store, max-age=0", "Pragma": "no-cache"}


class PageCreateIn(BaseModel):
    title: str
    format: str = PageFormat.MARKDOWN.value
    summary: str = ""
    category_id: str | None = None
    markdown_content: str | None = None
    html_content: str | None = None
    html_entry_path: str | None = "index.html"
    files: dict[str, str] | None = None
    tags: list[str] = Field(default_factory=list)
    collection_ids: list[str] = Field(default_factory=list)
    change_summary: str = ""
    created_by_type: str = CreatorType.USER.value
    source_conversation_id: str | None = None
    source_run_id: str | None = None
    source_message_id: str | None = None
    source_type: str | None = None
    source_id: str | None = None


class PageMetaIn(BaseModel):
    title: str | None = None
    summary: str | None = None
    category_id: str | None = None
    visibility: str | None = None
    tags: list[str] | None = None


class BatchDeleteIn(BaseModel):
    page_ids: list[str] = Field(default_factory=list)


class VersionIn(BaseModel):
    content_type: str | None = None
    markdown_content: str | None = None
    html_content: str | None = None
    html_entry_path: str | None = "index.html"
    files: dict[str, str] | None = None
    bundle_id: str | None = None
    change_summary: str = ""
    created_by_type: str = CreatorType.AGENT.value
    base_version_id: str | None = None
    source_conversation_id: str | None = None
    source_run_id: str | None = None
    source_message_id: str | None = None
    source_import_id: str | None = None


def _html_bundle(db: Session, owner_key: str, html_content: str | None, files: dict[str, str] | None, entry: str | None):
    payload: dict[str, bytes] = {}
    if files:
        payload = {path: content.encode("utf-8") for path, content in files.items()}
    if html_content is not None:
        entry_path = entry or "index.html"
        payload.setdefault(entry_path, html_content.encode("utf-8"))
    if not payload:
        raise KnowledgeError("HTML 页面内容不能为空")
    entry_path = entry or "index.html"
    if entry_path not in payload:
        raise KnowledgeError("HTML 入口文件不存在")
    bundle = save_bundle(db, owner_key, payload, root_entry=entry_path)
    return bundle.id, entry_path


@router.get("/search")
def search_knowledge_pages(
    q: str = Query(..., min_length=1, max_length=200),
    status: str | None = None,
    scope: str = "personal",
    limit: int = Query(12, ge=1, le=30),
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    if scope in ("public", "all") and not public_read_allowed(principal):
        raise HTTPException(403, "当前身份不能读取公共知识库")
    return search_service.search_knowledge(
        db, principal.owner_key, q, status=status or None, limit=limit, scope=scope
    )


@router.get("/pages")
def list_pages(
    status: str | None = None,
    category_id: str | None = None,
    collection_id: str | None = None,
    tag: str | None = None,
    q: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    items, total = store.list_pages(
        db,
        principal.owner_key,
        status=status,
        category_id=category_id,
        collection_id=collection_id,
        tag=tag,
        q=q,
        limit=limit,
        offset=offset,
    )
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@router.post("/pages")
def create_page(
    body: PageCreateIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    fmt = body.format
    bundle_id = None
    entry_path = body.html_entry_path
    if fmt == PageFormat.HTML.value or body.html_content is not None or body.files:
        fmt = PageFormat.HTML.value
        bundle_id, entry_path = _html_bundle(db, principal.owner_key, body.html_content, body.files, body.html_entry_path)
    page, version = store.create_page(
        db,
        principal.owner_key,
        title=body.title,
        format=fmt,
        summary=body.summary,
        category_id=body.category_id,
        markdown_content=body.markdown_content,
        bundle_id=bundle_id,
        html_entry_path=entry_path if fmt == PageFormat.HTML.value else None,
        tags=body.tags,
        collection_ids=body.collection_ids,
        change_summary=body.change_summary,
        created_by_type=body.created_by_type,
        source_conversation_id=body.source_conversation_id,
        source_run_id=body.source_run_id,
        source_message_id=body.source_message_id,
        source_type=body.source_type,
        source_id=body.source_id,
    )
    return {"page": store.serialize_page(db, page), "version": store.serialize_version(version)}


@router.post("/pages/batch-delete")
def batch_delete_pages(
    body: BatchDeleteIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    if not body.page_ids:
        raise KnowledgeError("请选择要删除的知识页")
    deleted = store.delete_pages(db, principal.owner_key, body.page_ids)
    return {"ok": True, "deleted": deleted, "count": len(deleted)}


@router.delete("/pages/{page_id}")
def delete_page(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    store.delete_page(db, principal.owner_key, page_id)
    return {"ok": True}


@router.get("/pages/{page_id}")
def get_page(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return store.get_page_detail(db, principal.owner_key, page_id)


@router.post("/pages/{page_id}/share")
def create_page_share(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    page = store.get_page(db, principal.owner_key, page_id)
    token = share_service.create_share_link(db, page)
    return {"token": token, "share_path": f"/share/{token}"}


@router.get("/pages/{page_id}/download")
def download_page(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    page = store.get_page(db, principal.owner_key, page_id)
    version_id = page.current_published_version_id or page.pending_version_id
    if not version_id:
        raise KnowledgeNotFound("页面还没有可下载的内容")
    version = store.get_version(db, principal.owner_key, page_id, version_id)
    return build_download_response(db, page, version)


@router.patch("/pages/{page_id}")
def update_page(
    page_id: str,
    body: PageMetaIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    changes = body.model_dump(exclude_unset=True)
    if "category_id" in changes and changes["category_id"] is None:
        changes["category_id"] = None
    page = store.update_page_meta(db, principal.owner_key, page_id, **changes)
    return store.serialize_page(db, page)


@router.get("/pages/{page_id}/versions")
def list_versions(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return store.list_versions(db, principal.owner_key, page_id)


@router.get("/pages/{page_id}/versions/{version_id}")
def get_version(
    page_id: str,
    version_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    version = store.get_version(db, principal.owner_key, page_id, version_id)
    return store.serialize_version(version)


@router.post("/pages/{page_id}/versions")
def create_version(
    page_id: str,
    body: VersionIn,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    page = store.get_page(db, principal.owner_key, page_id)
    content_type = body.content_type or page.format
    if body.markdown_content is not None and body.html_content is None and body.files is None and body.bundle_id is None:
        content_type = PageFormat.MARKDOWN.value
    bundle_id = body.bundle_id
    entry_path = body.html_entry_path
    if content_type == PageFormat.HTML.value and body.bundle_id is None:
        bundle_id, entry_path = _html_bundle(db, principal.owner_key, body.html_content, body.files, body.html_entry_path)
    version = store.create_pending_version(
        db,
        principal.owner_key,
        page_id,
        content_type=content_type,
        markdown_content=body.markdown_content,
        bundle_id=bundle_id,
        html_entry_path=entry_path if content_type == PageFormat.HTML.value else None,
        change_summary=body.change_summary,
        created_by_type=body.created_by_type,
        base_version_id=body.base_version_id,
        source_conversation_id=body.source_conversation_id,
        source_run_id=body.source_run_id,
        source_message_id=body.source_message_id,
        source_import_id=body.source_import_id,
    )
    page = store.get_page(db, principal.owner_key, page_id)
    return {"page": store.serialize_page(db, page), "version": store.serialize_version(version), "preview": preview.preview_payload(db, principal.owner_key, version.id)}


@router.post("/pages/{page_id}/versions/{version_id}/publish")
def publish_version(
    page_id: str,
    version_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return publish_service.publish_version(
        db, principal.owner_key, page_id, version_id, confirmed_by=principal.owner_key
    )


@router.post("/pages/{page_id}/versions/{version_id}/discard")
def discard_version(
    page_id: str,
    version_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return publish_service.discard_pending(db, principal.owner_key, page_id, version_id)


@router.post("/pages/{page_id}/versions/{version_id}/rollback")
def rollback_version(
    page_id: str,
    version_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    version = publish_service.rollback_page(
        db, principal.owner_key, page_id, version_id, created_by_type=CreatorType.USER.value
    )
    return {"version": store.serialize_version(version), "preview": preview.preview_payload(db, principal.owner_key, version.id)}


@router.post("/pages/{page_id}/archive")
def archive_page(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return publish_service.archive_page(db, principal.owner_key, page_id)


@router.post("/pages/{page_id}/restore")
def restore_page(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return publish_service.restore_page(db, principal.owner_key, page_id)


@router.post("/pages/{page_id}/sync-rag")
def sync_rag(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    from app.services.knowledge.rag_sync import sync_published_page

    page = store.get_page(db, principal.owner_key, page_id)
    status = sync_published_page(db, page)
    db.refresh(page)
    return {"sync_status": status, "page": store.serialize_page(db, page)}


@router.get("/preview/{version_id}")
def get_preview(
    version_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    return preview.preview_payload(db, principal.owner_key, version_id)


@router.get("/preview/{version_id}/assets/{asset_path:path}")
def preview_asset(
    version_id: str,
    asset_path: str,
    theme: str = "light",
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _, version = store.read_version_content(db, principal.owner_key, version_id)
    if not version.bundle_id:
        raise KnowledgeNotFound("资源不存在")
    if version.content_type == "html" and version.html_entry_path == asset_path:
        html = render_html_with_inlined_assets(db, version.bundle_id, asset_path, theme=theme)
        return HTMLResponse(html, headers=_PREVIEW_NO_CACHE)
    path, mime = find_bundle_file(db, version.bundle_id, asset_path)
    return FileResponse(path, media_type=mime, headers=_PREVIEW_NO_CACHE)


@router.get("/pages/{page_id}/assets/{asset_path:path}")
def page_asset(
    page_id: str,
    asset_path: str,
    theme: str = "light",
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    page = store.get_page(db, principal.owner_key, page_id)
    if page.visibility != "public" and page.owner_key != principal.owner_key:
        raise KnowledgeNotFound("知识页不存在")
    version_id = page.current_published_version_id or page.pending_version_id
    if not version_id:
        raise KnowledgeNotFound("页面没有可预览内容")
    version = store.get_version(db, principal.owner_key, page_id, version_id)
    if not version.bundle_id:
        raise KnowledgeNotFound("资源不存在")
    if version.content_type == "html" and version.html_entry_path == asset_path:
        html = render_html_with_inlined_assets(db, version.bundle_id, asset_path, theme=theme)
        return HTMLResponse(html, headers=_PREVIEW_NO_CACHE)
    path, mime = find_bundle_file(db, version.bundle_id, asset_path)
    return FileResponse(path, media_type=mime, headers=_PREVIEW_NO_CACHE)
