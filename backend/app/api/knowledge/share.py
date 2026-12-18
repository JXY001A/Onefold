"""免登录的只读分享页接口：按固定 token 读取正式发布内容与下载。"""

from __future__ import annotations

from fastapi import APIRouter, Depends
from fastapi.responses import FileResponse, HTMLResponse
from sqlalchemy.orm import Session

from app.db import get_db
from app.services.knowledge import share as share_service
from app.services.knowledge.bundles import find_bundle_file, render_html_with_inlined_assets
from app.services.knowledge.errors import KnowledgeNotFound
from app.services.knowledge.export import build_download_response

router = APIRouter()
# 分享链接固定指向当前发布版本，重新发布后需立即看到新内容
_PREVIEW_NO_CACHE = {"Cache-Control": "no-store, max-age=0", "Pragma": "no-cache"}


@router.get("/share/{token}")
def shared_page(token: str, db: Session = Depends(get_db)):
    return share_service.share_payload(db, token)


@router.get("/share/{token}/download")
def shared_download(token: str, db: Session = Depends(get_db)):
    page, version = share_service.resolve_share(db, token)
    return build_download_response(db, page, version)


@router.get("/share/{token}/assets/{asset_path:path}")
def shared_asset(
    token: str,
    asset_path: str,
    theme: str = "dark",
    db: Session = Depends(get_db),
):
    _, version = share_service.resolve_share(db, token)
    if not version.bundle_id:
        raise KnowledgeNotFound("资源不存在")
    if version.content_type == "html" and version.html_entry_path == asset_path:
        html = render_html_with_inlined_assets(db, version.bundle_id, asset_path, theme=theme)
        return HTMLResponse(html, headers=_PREVIEW_NO_CACHE)
    path, mime = find_bundle_file(db, version.bundle_id, asset_path)
    return FileResponse(path, media_type=mime, headers=_PREVIEW_NO_CACHE)
