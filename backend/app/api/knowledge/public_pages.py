"""公共知识页：普通用户只读浏览/检索，管理员发布、更新与下架。"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.capabilities import Capability, require_capability
from app.db import get_db
from app.knowledge_status import PageStatus
from app.models import KnowledgePage, KnowledgePageVersion
from app.services.documents.knowledge_access import PUBLIC_OWNER_KEY, public_read_allowed
from app.services.knowledge import preview, publication, store, taxonomy
from app.services.knowledge import share as share_service
from app.services.knowledge.bundles import find_bundle_file, render_html_with_inlined_assets
from app.services.knowledge.errors import KnowledgeNotFound
from app.services.knowledge.export import build_download_response
from app.services.knowledge.serializers import serialize_category
from ..core.deps import Principal, current_principal

router = APIRouter()
require_admin = require_capability(Capability.ADMIN_ACCESS)
# 公共快照/分享同步更新后不能继续命中旧 HTML 缓存
_PREVIEW_NO_CACHE = {"Cache-Control": "no-store, max-age=0", "Pragma": "no-cache"}


class PublicPublishIn(BaseModel):
    source_page_id: str
    version_id: str | None = None


class PublicPagePatchIn(BaseModel):
    title: str | None = None
    summary: str | None = None
    category_id: str | None = None
    tags: list[str] | None = None


class PublicCategoryIn(BaseModel):
    name: str
    parent_id: str | None = None
    description: str = ""
    aliases: list[str] = Field(default_factory=list)
    sort_order: int = 0


class PublicCategoryPatchIn(BaseModel):
    name: str | None = None
    description: str | None = None
    aliases: list[str] | None = None
    sort_order: int | None = None
    status: str | None = None


def _require_public_read(principal: Principal) -> None:
    if not public_read_allowed(principal):
        raise HTTPException(403, "当前身份不能读取公共知识库")


def _get_public_page(db: Session, page_id: str) -> KnowledgePage:
    page = db.get(KnowledgePage, page_id)
    if (
        page is None
        or page.owner_key != PUBLIC_OWNER_KEY
        or page.status != PageStatus.PUBLISHED.value
    ):
        raise KnowledgeNotFound("公共知识页不存在")
    return page


def _serve_version_asset(
    db: Session,
    version: KnowledgePageVersion,
    asset_path: str,
    theme: str,
):
    if not version.bundle_id:
        raise KnowledgeNotFound("资源不存在")
    if version.content_type == "html" and version.html_entry_path == asset_path:
        html = render_html_with_inlined_assets(db, version.bundle_id, asset_path, theme=theme)
        return HTMLResponse(html, headers=_PREVIEW_NO_CACHE)
    path, mime = find_bundle_file(db, version.bundle_id, asset_path)
    return FileResponse(path, media_type=mime, headers=_PREVIEW_NO_CACHE)


def _public_version(db: Session, version_id: str) -> tuple[KnowledgePage, KnowledgePageVersion]:
    version = db.get(KnowledgePageVersion, version_id)
    if version is None:
        raise KnowledgeNotFound("版本不存在")
    page = db.get(KnowledgePage, version.page_id)
    if (
        page is None
        or page.owner_key != PUBLIC_OWNER_KEY
        or page.status != PageStatus.PUBLISHED.value
        or page.current_published_version_id != version.id
    ):
        raise KnowledgeNotFound("公共知识页版本不存在")
    return page, version


# ---------- 公共只读接口 ----------


@router.get("/public/pages")
def list_public_pages(
    category_id: str | None = None,
    collection_id: str | None = None,
    tag: str | None = None,
    q: str | None = None,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _require_public_read(principal)
    items, total = store.list_pages(
        db,
        PUBLIC_OWNER_KEY,
        status=PageStatus.PUBLISHED.value,
        category_id=category_id,
        collection_id=collection_id,
        tag=tag,
        q=q,
        limit=limit,
        offset=offset,
    )
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@router.get("/public/pages/{page_id}")
def get_public_page(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _require_public_read(principal)
    _get_public_page(db, page_id)
    return store.get_page_detail(db, PUBLIC_OWNER_KEY, page_id)


@router.post("/public/pages/{page_id}/share")
def create_public_page_share(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _require_public_read(principal)
    page = _get_public_page(db, page_id)
    token = share_service.create_share_link(db, page)
    return {"token": token, "share_path": f"/share/{token}"}


@router.get("/public/pages/{page_id}/download")
def download_public_page(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _require_public_read(principal)
    page = _get_public_page(db, page_id)
    if not page.current_published_version_id:
        raise KnowledgeNotFound("页面还没有可下载的内容")
    version = store.get_version(db, PUBLIC_OWNER_KEY, page_id, page.current_published_version_id)
    return build_download_response(db, page, version)


@router.get("/public/pages/{page_id}/versions")
def list_public_versions(
    page_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _require_public_read(principal)
    _get_public_page(db, page_id)
    versions = store.list_versions(db, PUBLIC_OWNER_KEY, page_id)
    return [item for item in versions if item.get("status") == "published"]


@router.get("/public/pages/{page_id}/assets/{asset_path:path}")
def public_page_asset(
    page_id: str,
    asset_path: str,
    theme: str = "light",
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _require_public_read(principal)
    page = _get_public_page(db, page_id)
    if not page.current_published_version_id:
        raise KnowledgeNotFound("页面没有可预览内容")
    version = store.get_version(db, PUBLIC_OWNER_KEY, page_id, page.current_published_version_id)
    return _serve_version_asset(db, version, asset_path, theme)


@router.get("/public/preview/{version_id}")
def get_public_preview(
    version_id: str,
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _require_public_read(principal)
    _, _ = _public_version(db, version_id)
    payload = preview.preview_payload(db, PUBLIC_OWNER_KEY, version_id)
    render = payload.get("render") or {}
    if render.get("content_type") == "html" and render.get("html_entry_path"):
        render["html_url"] = (
            f"/api/knowledge/public/preview/{version_id}/assets/{render['html_entry_path']}"
        )
    return payload


@router.get("/public/preview/{version_id}/assets/{asset_path:path}")
def public_preview_asset(
    version_id: str,
    asset_path: str,
    theme: str = "light",
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _require_public_read(principal)
    _, version = _public_version(db, version_id)
    return _serve_version_asset(db, version, asset_path, theme)


@router.get("/public/categories")
def list_public_categories(
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _require_public_read(principal)
    return taxonomy.list_categories(db, PUBLIC_OWNER_KEY)


@router.get("/public/collections")
def list_public_collections(
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _require_public_read(principal)
    return taxonomy.list_collections(db, PUBLIC_OWNER_KEY)


@router.get("/public/tags")
def list_public_tags(
    principal: Principal = Depends(current_principal),
    db: Session = Depends(get_db),
):
    _require_public_read(principal)
    return taxonomy.list_tags(db, PUBLIC_OWNER_KEY)


# ---------- 管理员发布管理接口 ----------


@router.get("/admin/public-pages")
def admin_list_public_pages(
    status: str | None = None,
    limit: int = Query(100, ge=1, le=200),
    offset: int = Query(0, ge=0),
    _admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    items, total = store.list_pages(
        db, PUBLIC_OWNER_KEY, status=status or None, limit=limit, offset=offset
    )
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@router.post("/admin/public-pages/publish")
def admin_publish_public_page(
    body: PublicPublishIn,
    admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return publication.publish_public_page(
        db, admin.id, body.source_page_id, version_id=body.version_id
    )


@router.post("/admin/public-pages/{public_page_id}/sync")
def admin_sync_public_page(
    public_page_id: str,
    admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return publication.sync_public_page_from_source(db, admin.id, public_page_id)


@router.post("/admin/public-pages/{public_page_id}/unpublish")
def admin_unpublish_public_page(
    public_page_id: str,
    admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return {"page": publication.unpublish_public_page(db, admin.id, public_page_id)}


@router.patch("/admin/public-pages/{public_page_id}")
def admin_update_public_page(
    public_page_id: str,
    body: PublicPagePatchIn,
    admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    changes = body.model_dump(exclude_unset=True)
    page = publication.update_public_page_meta(db, admin.id, public_page_id, **changes)
    return store.serialize_page(db, page)


@router.post("/admin/public/categories")
def admin_create_public_category(
    body: PublicCategoryIn,
    _admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    cat = taxonomy.create_category(
        db,
        PUBLIC_OWNER_KEY,
        name=body.name,
        parent_id=body.parent_id,
        description=body.description,
        aliases=body.aliases,
        created_by="admin",
        sort_order=body.sort_order,
    )
    return serialize_category(cat)


@router.patch("/admin/public/categories/{category_id}")
def admin_update_public_category(
    category_id: str,
    body: PublicCategoryPatchIn,
    _admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    cat = taxonomy.update_category(
        db, PUBLIC_OWNER_KEY, category_id, **body.model_dump(exclude_unset=True)
    )
    return serialize_category(cat)


@router.delete("/admin/public/categories/{category_id}")
def admin_delete_public_category(
    category_id: str,
    _admin: Principal = Depends(require_admin),
    db: Session = Depends(get_db),
):
    taxonomy.delete_category(db, PUBLIC_OWNER_KEY, category_id)
    return {"ok": True}
